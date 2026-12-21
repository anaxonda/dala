import assert from "node:assert/strict"
import test from "node:test"
import { layoutPages, type PdfPage, type PdfRun } from "./pdf-layout.ts"

function run(text: string, x0: number, y0: number, x1: number, size = 10, bold = false): PdfRun {
  return { text, x0, y0, x1, y1: y0 + size, size, font: bold ? "Serif-Bold" : "Serif", bold }
}

function page(...runs: PdfRun[]): PdfPage {
  return { width: 600, height: 800, runs }
}

test("reflows regular columns in order around page-spanning text", () => {
  const title = run("Field conditions in the lower catchment", 90, 60, 455, 20, true)
  const bridge = run("Additional observations in both survey zones", 80, 210, 475, 16, true)
  const rows = [120, 134, 148, 162, 250, 264, 278, 292]
  const columns = rows.flatMap((y, i) => [
    run(`West station reading ${i + 1}`, 54, y, 258),
    run(`East station reading ${i + 1}`, 330, y, 530),
  ])
  const [lines] = layoutPages([page(...columns.reverse(), bridge, title)])
  assert.deepEqual(lines.map(line => line.text), [
    title.text,
    ...rows.slice(0, 4).map((_, i) => `West station reading ${i + 1}`),
    ...rows.slice(0, 4).map((_, i) => `East station reading ${i + 1}`),
    bridge.text,
    ...rows.slice(4).map((_, i) => `West station reading ${i + 5}`),
    ...rows.slice(4).map((_, i) => `East station reading ${i + 5}`),
  ])
  assert.equal(lines[0].column, undefined)
  assert.equal(lines[1].column, 0)
  assert.equal(lines[5].column, 1)
  assert.equal(lines[5].paragraphStart, true)
  assert.equal(lines[9].heading, "h2")
})

test("recognizes a stable gutter between staggered text baselines", () => {
  const rows = [80, 96, 112, 128, 144]
  const [lines] = layoutPages([page(...rows.flatMap((y, i) => [
    run(`Located near upper stream ${i}`, 50, y, 250),
    run(`Located near lower stream ${i}`, 335, y + 5, 530),
  ]))])
  assert.deepEqual(lines.map(line => line.column), [0, 0, 0, 0, 0, 1, 1, 1, 1, 1])
  assert.equal(lines[4].text, "Located near upper stream 4")
  assert.equal(lines[5].text, "Located near lower stream 0")
})

test("a single wide inline gap does not impose columns on a page", () => {
  const [lines] = layoutPages([page(
    run("Opening line of the report", 40, 70, 500),
    run("A left-hand label", 40, 85, 150),
    run("A separated right-hand value", 400, 85, 560),
    run("The report continues with one line of text", 40, 100, 500),
  )])
  assert.deepEqual(lines.map(line => line.text), [
    "Opening line of the report", "A left-hand label A separated right-hand value", "The report continues with one line of text",
  ])
  assert.ok(lines.every(line => line.column === undefined))
})

test("derives typography and paragraph boundaries across pages", () => {
  const body = (text: string, y: number, x = 48) => run(text, x, y, 490)
  const [first, second, blank] = layoutPages([
    page(run("D-1", 285, 19, 301), run("Abstract", 48, 50, 102), body("The survey records sites in the lower catchment.", 70),
      body("Each site was measured at the end of winter.", 83), body("Additional sites were measured in spring.", 96, 63),
      body("3", 110), body("New measurements were verified separately.", 131), run("1", 280, 765, 290)),
    page(run("2.1 Local results", 50, 80, 200, 10, true),
      body("The recorded data show a moderate change.", 100), run("Table 2. Catchment estimates", 52, 125, 300, 14)),
    page(),
  ])
  assert.deepEqual(first.map(line => line.text), [
    "Abstract", "The survey records sites in the lower catchment.", "Each site was measured at the end of winter.",
    "Additional sites were measured in spring.", "3", "New measurements were verified separately.",
  ])
  assert.deepEqual(first.map(line => line.paragraphStart), [true, true, false, true, false, true])
  assert.equal(first[0].heading, "h2")
  assert.equal(second[0].heading, "h3")
  assert.equal(second[0].bodySize, 10)
  assert.equal(second[2].heading, undefined)
  assert.equal(second[2].caption, true)
  assert.deepEqual(blank, [])
})

test("retains run positions through spacing, whitespace normalization, and superscript attachment", () => {
  const marker = run("7", 112, 97, 115, 6)
  const body = run("Water  level", 48, 100, 108)
  const [lines] = layoutPages([page(
    run("was stable.", 120, 100, 180), { ...body }, marker, body,
    run("主要", 48, 115, 66), run("潮位", 68, 115, 86), run("。", 88, 115, 97),
  )])
  assert.equal(lines[0].text, "Water level7 was stable.")
  assert.deepEqual(lines[0].runs.map(item => item.text), ["Water  level", "7", "was stable."])
  assert.deepEqual(lines[0].runOffsets, [0, 11, 13])
  assert.equal(lines[1].text, "主要潮位。")
})

test("retains a raised marker that shares a row with a staggered right column", () => {
  const rows = [80, 96, 112, 128, 144]
  const [lines] = layoutPages([page(...rows.flatMap((y, i) => [
    run(`Located near upper stream ${i}`, 50, y, 250),
    run(`Located near lower stream ${i}`, 335, y - 5, 530),
  ]), run("7", 253, 79, 257, 6))])
  assert.equal(lines[0].text, "Located near upper stream 07")
  assert.equal(lines[5].text, "Located near lower stream 0")
})
