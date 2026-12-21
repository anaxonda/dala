import assert from "node:assert/strict"
import test from "node:test"
import { joinPdfLines, normalizePdfNoteLabel, preparePdfLinks } from "./pdf-links.ts"
import type { PdfLine, PdfRun } from "./pdf-layout.ts"

function run(text: string, x0: number, y0: number, size = 12, font = "Helvetica"): PdfRun {
  return { text, x0, y0, x1: x0 + text.length * 6, y1: y0 + size, font, size, bold: false }
}

function line(text: string, y0: number, extra: Partial<PdfLine> = {}): PdfLine {
  const row = run(text, 72, y0)
  return { ...row, bodySize: 12, runs: [row], caption: false, paragraphStart: false, ...extra }
}

function marked(prefix: string, label: string, y0: number, font?: string): PdfLine {
  const prose = run(prefix, 72, y0)
  const mark = run(label, prose.x1, y0 - 2, 7, font)
  return line(prefix + label, y0, {
    y0: mark.y0, x1: mark.x1, runs: [prose, mark], runOffsets: [0, prefix.length],
  })
}

test("preserves safe annotation text, wrapped links, and page destinations", () => {
  const first = line("See & proof.", 60)
  const second = line("A second line.", 80)
  const target = line("An anchor to keep.", 90)
  const dangerous = line("Unsafe link", 120)
  const linked = preparePdfLinks([[first, second, dangerous], [target], []], [[
    { x0: 72, x1: 100, y0: 58, y1: 74, url: "https://example.org/?q=1&v=2" },
    { x0: 103, x1: 160, y0: 55, y1: 95, page: 1, y: 92 },
    { x0: 72, x1: 135, y0: 120, y1: 136, url: "javascript:alert(1)" },
    { x0: 72, x1: 99, y0: 78, y1: 95, page: 2 },
  ]])
  const anchor = 'href="#pdf-target-2-1"'
  assert.match(linked.renderLine(first), /href="https:\/\/example.org\/\?q=1&amp;v=2">See &amp;<\/a>/)
  assert.ok(linked.renderLine(first).includes(anchor))
  assert.ok(linked.renderLine(second).includes(anchor))
  assert.match(linked.renderLine(second), /href="#pdf-page-3"/)
  assert.equal(linked.renderTargets(target), '<a id="pdf-target-2-1"></a>')
  assert.equal(linked.renderLine(dangerous), "Unsafe link")
  assert.equal(joinPdfLines(["informa-", linked.renderLine(target).replace("An anchor to keep.", "tion")]),
    'informa<a id="pdf-target-2-1"></a>tion')
})

test("extracts raised-marker footnotes and preserves continuation and note links", () => {
  const ref = marked("Evidence.", "1", 58)
  const noteMark = run("1", 72, 694, 7)
  const noteText = run("Read the note.", 78, 700, 10)
  const note = line("1Read the note.", 694, { size: 10, y1: 710, runs: [noteMark, noteText] })
  const continuation = line("The rest of the explanation.", 686, { size: 10 })
  const caption = line("Figure 1. Caption", 692, { caption: true, size: 10 })
  const linked = preparePdfLinks([[ref, note], [line("Body continuation.", 68), continuation], [caption]], [[
    { x0: 78, x1: 162, y0: 700, y1: 710, url: "https://doi.org/10.1000/sample" },
  ]], [{ height: 792 }, { height: 792 }, { height: 792 }])
  assert.deepEqual(linked.pages.map(page => page.map(item => item.text)),
    [["Evidence.1"], ["Body continuation."], ["Figure 1. Caption"]])
  assert.match(linked.renderLine(ref), /Evidence\.<sup class="pdf-note-ref"><a id="pdf-note-ref-1-1" href="#pdf-note-1">1<\/a><\/sup>/)
  const notes = linked.renderNotes()
  assert.match(notes, /<strong>1\.<\/strong> <a href="https:\/\/doi.org\/10.1000\/sample">Read the note\.<\/a> The rest of the explanation\./)
  assert.match(notes, /href="#pdf-note-ref-1-1" class="pdf-note-backref"/)
})

test("separates restarted endnotes using explicit destinations and leaves ambiguous references legible", () => {
  const explicit = marked("Context.", "1", 58)
  const inferred = marked("Evidence.", "1", 75)
  const math = marked("The value is x", "1", 95, "CMMI10")
  const first = line("[1] Earlier explanation.", 90)
  const second = line("[1] Later explanation.", 90)
  const src = [explicit, inferred, math]
  const heading = () => line("Endnotes", 70, { size: 16, heading: "h2" })
  const linked = preparePdfLinks([src, [], [heading(), first], [heading(), second]], [[
    { x0: explicit.x1 - 6, x1: explicit.x1, y0: explicit.y0, y1: explicit.y0 + 8, page: 3, y: 90 },
  ]])
  assert.match(linked.renderLine(explicit), /href="#pdf-note-2">1<\/a>/)
  assert.equal(linked.renderLine(inferred), "Evidence.1")
  assert.equal(linked.renderLine(math), "The value is x1")
  assert.deepEqual(linked.pages.slice(2), [[], []])
  assert.match(linked.renderNotes(), /Earlier explanation.*Later explanation/)
})

test("does not misread a linked bibliography entry as a bottom note", () => {
  const citation = line("See [1] for details.", 68)
  const heading = line("References", 96, { heading: "h2", size: 16 })
  const bibliography = line("[1] Author and book title.", 700)
  const linked = preparePdfLinks([[citation], [heading, bibliography]], [[
    { x0: 96, x1: 114, y0: 68, y1: 80, page: 1, y: 700 },
  ]], [{ height: 792 }, { height: 792 }])
  assert.match(linked.renderLine(citation), /<a class="pdf-internal-link" href="#pdf-target-2-2">\[1\]<\/a>/)
  assert.equal(linked.renderNotes(), "")
})

test("keeps restarted column notes separate", () => {
  const left = { ...marked("Left evidence.", "iv", 58), column: 0 }
  const right = { ...marked("Right evidence.", "iv", 58), column: 1, x0: 330, x1: 430 }
  function note(x0: number, column: number, text: string) {
    const label = run("iv", x0, 690, 7)
    return line("iv" + text, 690, {
      x0, column, size: 10, runs: [label, run(text, label.x1, 695, 10)], y1: 705,
    })
  }
  const linked = preparePdfLinks([[left, note(72, 0, "Chapter one."), right, note(330, 1, "Chapter two.")]], [],
    [{ height: 792 }])
  assert.deepEqual(linked.pages, [[left, right]])
  assert.match(linked.renderLine(left), /href="#pdf-note-1">iv<\/a>/)
  assert.match(linked.renderLine(right), /href="#pdf-note-2">iv<\/a>/)
  assert.match(linked.renderNotes(), /Chapter one\..*Chapter two\./)
})

test("recognizes a body-sized bottom note with an explicit matching destination", () => {
  const citation = line("See [1] for details.", 68)
  const note = line("[1] A body-sized note.", 698)
  const linked = preparePdfLinks([[citation, note]], [[
    { x0: 96, x1: 114, y0: 68, y1: 80, page: 0, y: 704 },
  ]], [{ height: 792 }])
  assert.match(linked.renderLine(citation), /class="pdf-note-ref"/)
  assert.match(linked.renderNotes(), /A body-sized note/)
  assert.deepEqual(linked.pages, [[citation]])
})

test("joins isolated superscript rows to adjacent note text and leaves the running footer in place", () => {
  const first = marked("A requirement.", "25", 275)
  const second = marked("No procedure.", "26", 329)
  function small(text: string, x: number, y: number, size: number): PdfLine {
    const fragment = run(text, x, y, size)
    return line(text, y, { ...fragment, bodySize: 11, runs: [fragment] })
  }
  const marker25 = { ...small("25", 54, 678, 6), column: 0 }
  const body25 = small("A technical definition.", 67, 678.66, 9)
  const marker26 = { ...small("26", 54, 704, 6), column: 0 }
  const body26 = { ...small("An operations reference.", 67, 704.64, 9), column: 0 }
  const footer = small("Inspector General 18", 345, 747, 10)
  const linked = preparePdfLinks([[first, second, marker25, body25, marker26, body26, footer]], [[
    { x0: first.x1 - 12, x1: first.x1, y0: first.y0, y1: first.y0 + 8, page: 0, y: 678 },
    { x0: second.x1 - 12, x1: second.x1, y0: second.y0, y1: second.y0 + 8, page: 0, y: 704 },
  ]], [{ height: 792 }])
  assert.deepEqual(linked.pages, [[first, second, footer]])
  assert.match(linked.renderLine(first), /href="#pdf-note-1">25<\/a>/)
  assert.match(linked.renderLine(second), /href="#pdf-note-2">26<\/a>/)
  assert.match(linked.renderNotes(), /<strong>25\.<\/strong>\s+A technical definition\..*<strong>26\.<\/strong>\s+An operations reference\./)
  assert.doesNotMatch(linked.renderNotes(), /Inspector General/)
})

test("normalizes common superscript and compatibility note markers", () => {
  assert.deepEqual(["¹", "[１２]", "[iv]", "[a]", "†", "**"].map(normalizePdfNoteLabel),
    ["1", "12", "iv", "a", "†", "**"])
})

test("keeps the bottom of dense bibliography and affiliation lists in place", () => {
  for(const labels of [["[15] Smith","[16] Jones","[17] Reed"],["1 University","2 Institute","3 College"]]){
    const rows=labels.map((text,i)=>line(text,650+i*16,{size:9}))
    const parsed=preparePdfLinks([[line("Prose",50),...rows]], [[]], [{height:792}])
    assert.equal(parsed.renderNotes(),"")
    assert.ok(rows.every(row=>parsed.pages[0].includes(row)))
  }
})
