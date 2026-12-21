import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { pdfChapters, pdfDocumentTitle } from "./pdf-chapters.ts"
import type { PdfPage, PdfRun } from "./pdf-layout.ts"

const pdf = "https://example.org/Coffee%20Science.pdf?download=1&name=one"

function run(text: string, y: number, size = 12, x = 72): PdfRun {
  return {
    text, x0: x, x1: x + text.length * size / 2, y0: y, y1: y + size,
    size, font: size > 12 ? "Helvetica-Bold" : "Helvetica", bold: size > 12,
  }
}

const page = (...runs: PdfRun[]): PdfPage => ({ width: 612, height: 792, runs })

test("PDF metadata wins over the filename and the original URL is preserved", t => {
  const chapters = pdfChapters([
    page(run("Coffee & Science", 48, 24),
      run("Early coffeehouses collected know-", 110),
      run("ledge <script> in nearby towns.", 125),
      run("This is a separate paragraph.", 154, 12, 90)),
  ], [[]], { url: pdf, title: " Coffee & Science ", author: " Pat Example ", outline: [] })
  assert.equal(chapters.length, 1)
  assert.equal(chapters[0].title, "Coffee & Science")
  assert.equal(chapters[0].author, "Pat Example")
  assert.equal(chapters[0].url, pdf)
  const { window } = new JSDOM(chapters[0].html)
  t.after(() => window.close())
  const doc = window.document
  assert.equal(doc.querySelector("a")?.href, pdf)
  assert.equal(doc.querySelector("script"), null)
  const paragraphs = [...doc.querySelectorAll("#pdf-page-1 > p")].map(paragraph => paragraph.textContent)
  assert.deepEqual(paragraphs, [
    "Early coffeehouses collected knowledge <script> in nearby towns.",
    "This is a separate paragraph.",
  ])
  assert.doesNotMatch(doc.body.textContent!, /Coffee & Science/)
  assert.equal(pdfDocumentTitle({ url: pdf }), "Coffee Science.pdf")
  assert.equal(pdfDocumentTitle({ url: "https://example.org/%FF.pdf" }), "%FF.pdf")
})

test("PDF outline splits chapters at positions on the same page and retains nested headings", t => {
  const chapters = pdfChapters([
    page(run("Introduction", 60, 18), run("An introduction without a label.", 88),
      run("Early results", 124), run("The first named subsection has body text.", 147),
      run("Conclusions", 176, 18), run("A later chapter has both reading and notes.", 210)),
    page(run("The last PDF page continues the conclusions.", 54)),
  ], [[]], {
    url: pdf, outline: [
      { title: "Introduction", page: 0, y: 58, level: 1 },
      { title: "Early results", page: 0, y: 120, level: 2 },
      { title: "Conclusions", page: 0, y: 175, level: 1 },
      { title: "Invalid page", page: 7, level: 1 },
    ],
  })
  assert.deepEqual(chapters.map(chapter => chapter.title), ["Introduction", "Conclusions"])
  const { window } = new JSDOM(chapters.map(chapter => chapter.html).join(""))
  t.after(() => window.close())
  const doc = window.document
  assert.equal(doc.querySelectorAll("#pdf-page-1").length, 1)
  assert.equal(doc.querySelectorAll("#pdf-page-2").length, 1)
  assert.equal(doc.querySelector("h3")?.textContent, "Early results")
  assert.equal(doc.querySelector(".pdf-contents ul ul a")?.textContent, "Early results")
  for (const link of doc.querySelectorAll(".pdf-contents a")) {
    assert.ok(doc.getElementById(link.getAttribute("href")!.slice(1)))
  }
  assert.doesNotMatch(chapters[1].html, /first named subsection/)
})

test("detected major headings split unbookmarked PDFs and page links survive the split", t => {
  const jump = run("Jump to Results", 150)
  const chapters = pdfChapters([
    page(run("1. Methods", 70, 18), run("The methods chapter describes experiments.", 98), jump),
    page(run("2. Results", 70, 18), run("The results chapter documents observations.", 98)),
  ], [[{ x0: jump.x0, y0: jump.y0, x1: jump.x1, y1: jump.y1, page: 1 }], []],
  { url: pdf, outline: [] })
  assert.deepEqual(chapters.map(chapter => chapter.title), ["1. Methods", "2. Results"])
  const { window } = new JSDOM(chapters[0].html)
  t.after(() => window.close())
  const link = window.document.querySelector('a[href="#pdf-page-2"]')
  assert.equal(link?.textContent, "Jump to Results")
  assert.match(chapters[1].html, /id="pdf-page-2"/)
  assert.doesNotMatch(chapters[0].html, /id="pdf-page-2"/)
})

test("textless PDF pages retain anchors and an OCR notice", () => {
  const [chapter] = pdfChapters([page(), page()], [], { url: pdf, outline: [] })
  assert.equal(chapter.title, "Coffee Science.pdf")
  assert.match(chapter.html, /require OCR/)
  assert.match(chapter.html, /id="pdf-page-1"/)
  assert.match(chapter.html, /id="pdf-page-2"/)
})

test("unindented prose continues across a PDF page break without losing page targets", t => {
  const [chapter] = pdfChapters([
    page(run("Since the evidence came from many independ-", 360)),
    page(run("ent experiments, it was decisive.", 80),
      run("The next paragraph is separate.", 125, 12, 90)),
  ], [], { url: pdf, outline: [] })
  const { window } = new JSDOM(chapter.html)
  t.after(() => window.close())
  const doc = window.document
  assert.equal(doc.querySelector("#pdf-page-1 > p")?.textContent,
    "Since the evidence came from many independent experiments, it was decisive.")
  assert.equal(doc.querySelector("#pdf-page-2 > p")?.textContent, "The next paragraph is separate.")
})

test("a production cover bookmark uses the document title", () => {
  const chapters=pdfChapters([page(run("first paragraph", 50))],[[]],{
    title:"Mission audit",url:pdf,outline:[{title:"artemis 2 cover 5",page:0,level:1}],
  })
  assert.equal(chapters[0].title,"Mission audit")
})
