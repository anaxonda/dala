export interface PdfRun {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  size: number
  font: string
  bold: boolean
}

export interface PdfPage {
  width: number
  height: number
  runs: PdfRun[]
}

export interface PdfLine extends PdfRun {
  runs: PdfRun[]
  runOffsets?: number[]
  bodySize: number
  heading?: "h2" | "h3"
  column?: number
  caption: boolean
  paragraphStart: boolean
}

interface Row {
  baseline: number
  runs: PdfRun[]
}

interface Gap {
  left: number
  right: number
  row: number
}

const caption = /^(?:Figure|Fig\.|Table)\s+[A-Z]?\d+(?:[.:—–\s]|$)/i
const pageNumber = /^(?:[A-Z]{1,3}[-–])?\d+$/
const numberedHeading = /^(\d+(?:\.\d+)*|[A-Z](?:\.\d+)+)[.)]?\s+\S/
const sectionHeading = /^(?:abstract|references|bibliography|appendix|online appendix)$/i
const noteMarker = /^[\d*†‡§,–-]{1,5}$/

const sizeOf = (run: PdfRun) => Math.max(.1, Math.round(run.size * 10) / 10)
const weightOf = (run: PdfRun) => run.text.replace(/\s/g, "").length
const centerX = (run: PdfRun) => (run.x0 + run.x1) / 2
const atLeft = (a: PdfRun, b: PdfRun) => a.x0 - b.x0 || a.y0 - b.y0
const atTop = (a: PdfRun, b: PdfRun) => a.y0 - b.y0 || a.x0 - b.x0

function validRuns(runs: PdfRun[]): PdfRun[] {
  const distinct = new Set<string>()
  return runs.filter(run => {
    if (!run.text.trim() || run.size <= 0 ||
        ![run.x0, run.y0, run.x1, run.y1, run.size].every(Number.isFinite) ||
        run.x1 < run.x0 || run.y1 < run.y0) return false
    const key = JSON.stringify([run.text, ...[run.x0, run.y0, run.x1, run.y1].map(value => Math.round(value * 2))])
    if (distinct.has(key)) return false
    distinct.add(key)
    return true
  })
}

function sizeHistogram(runs: Iterable<PdfRun>): [number, number][] {
  const sizes = new Map<number, number>()
  for (const run of runs) {
    const size = sizeOf(run)
    sizes.set(size, (sizes.get(size) ?? 0) + weightOf(run))
  }
  return [...sizes].sort((a, b) => b[1] - a[1])
}

function estimateBodySize(pages: PdfRun[][]): number {
  const sizes = sizeHistogram(pages.slice(0, 5).flat())
  const [mode, count] = sizes[0] ?? [12, 0]
  return sizes.reduce((largest, [size, frequency]) =>
    size <= mode * 1.35 && frequency >= count * .5 ? Math.max(largest, size) : largest, mode)
}

function makeRows(runs: PdfRun[], bodySize: number): Row[] {
  const rows: Row[] = []
  const tolerance = Math.max(1.5, Math.min(3, bodySize * .25))
  for (const run of [...runs].sort((a, b) => a.y1 - b.y1 || atLeft(a, b))) {
    const row = rows.at(-1)
    if (row && run.y1 - row.baseline <= tolerance) row.runs.push(run)
    else rows.push({ baseline: run.y1, runs: [run] })
  }

  // Superscripts can arrive on their own baseline. Join short markers to a
  // nearby normal baseline when they sit immediately beside a text run.
  for (const [index, row] of rows.entries()) {
    const isMarker = (run: PdfRun) => run.size <= bodySize * .85 && noteMarker.test(run.text.trim())
    if (!row.runs.some(isMarker)) continue
    const nearby: Row[] = []
    for (let next = index + 1; next < rows.length && rows[next].baseline - row.baseline <= bodySize * .8; next++) {
      if (rows[next].runs.some(run => run.size >= bodySize * .9)) nearby.push(rows[next])
    }
    row.runs = row.runs.filter(marker => {
      if (!isMarker(marker)) return true
      const beside = (run: PdfRun) => run.size >= bodySize * .9 &&
        marker.x0 >= run.x1 - 1 && marker.x0 <= run.x1 + bodySize * .45 &&
        marker.y1 > run.y0 && marker.y0 < run.y1
      if (row.runs.some(beside)) return true
      const owner = nearby.find(candidate => candidate.runs.some(beside))
      if (!owner) return true
      owner.runs.push(marker)
      return false
    })
  }
  return rows.filter(row => row.runs.length).map(row => ({ ...row, runs: row.runs.sort(atLeft) }))
}

function columnGutter(rows: Row[], width: number, bodySize: number): number | undefined {
  const gaps: Gap[] = []
  const minGap = Math.max(20, bodySize * 2)
  const regularRows = rows.map(row => row.runs.filter(run => Math.abs(run.size - bodySize) < bodySize * .1))

  function addGap(left: number, right: number, row: number) {
    const center = (left + right) / 2
    if (right - left >= minGap && center > width * .3 && center < width * .7) {
      gaps.push({ left: Math.max(left, width * .3), right: Math.min(right, width * .7), row })
    }
  }

  for (const [index, regular] of regularRows.entries()) {
    if (!regular.length) continue
    let leftWeight = 0
    let rightWeight = regular.reduce((count, run) => count + weightOf(run), 0)
    let rightmost = regular[0].x0
    for (const run of regular) {
      if (leftWeight >= 12 && rightWeight >= 12) addGap(rightmost, run.x0, index)
      const weight = weightOf(run)
      leftWeight += weight
      rightWeight -= weight
      rightmost = Math.max(rightmost, run.x1)
    }

    // Columns may have staggered baselines. A pair of nearby regular-text
    // rows can support the same gutter when their whole line boxes are apart.
    if (leftWeight < 12) continue
    const firstX = regular[0].x0
    for (let neighbor = index + 1; neighbor < rows.length &&
         rows[neighbor].baseline - rows[index].baseline <= bodySize * .65; neighbor++) {
      const other = regularRows[neighbor]
      if (other.reduce((count, run) => count + weightOf(run), 0) < 12) continue
      const otherRight = other.reduce((edge, run) => Math.max(edge, run.x1), other[0].x1)
      if (rightmost < other[0].x0) addGap(rightmost, other[0].x0, index)
      if (otherRight < firstX) addGap(otherRight, firstX, index)
    }
  }

  // Find the horizontal interval with the most distinct supporting rows.
  // Counting row IDs avoids letting one loosely spaced line choose a gutter.
  const events = gaps.flatMap(({ left, right, row }) => [
    { x: left, row, delta: 1 }, { x: right, row, delta: -1 },
  ]).sort((a, b) => a.x - b.x)
  const active = new Map<number, number>()
  let support = 4
  let bestWidth = 0
  let gutter: number | undefined
  for (let index = 0; index < events.length;) {
    const x = events[index].x
    do {
      const event = events[index++]
      const count = (active.get(event.row) ?? 0) + event.delta
      if (count) active.set(event.row, count)
      else active.delete(event.row)
    } while (events[index]?.x === x)
    const interval = (events[index]?.x ?? x) - x
    if (interval > 0 && (active.size > support || (active.size === support && interval > bestWidth))) {
      support = active.size
      bestWidth = interval
      gutter = x + interval / 2
    }
  }
  return gutter
}

const joinedScript = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Thai}/u
const closePunctuation = /^[,.;:!?%\)\]\}、。，！？」』）]/u
const openPunctuation = /[\(\[\{「『（]$/u

function lineText(runs: PdfRun[]): { text: string; runOffsets: number[] } {
  let text = ""
  const runOffsets: number[] = []
  let previous: PdfRun | undefined
  for (const run of runs) {
    if (previous) {
      const gap = run.x0 - previous.x1
      const explicitSpace = /\s$/.test(previous.text) || /^\s/.test(run.text)
      const minimumSpace = Math.min(run.size, previous.size) * .16
      const raisedMarker = run.y1 < previous.y1 - 1 && run.size <= previous.size * .85 && noteMarker.test(run.text.trim())
      const packed = raisedMarker || closePunctuation.test(run.text) || openPunctuation.test(previous.text) ||
        (joinedScript.test(previous.text.trim().slice(-1)) && joinedScript.test(run.text.trim()[0] ?? ""))
      if (explicitSpace || (!packed && gap > Math.max(1, minimumSpace))) text += " "
    }
    runOffsets.push(text.length)
    text += run.text.trim().replace(/\s+/g, " ")
    previous = run
  }
  return { text, runOffsets }
}

function makeLine(runs: PdfRun[], bodySize: number, column?: number): PdfLine {
  const size = sizeHistogram(runs)[0][0]
  const fontRun = runs.reduce((longest, run) => weightOf(run) > weightOf(longest) ? run : longest)
  const boldWeight = runs.reduce((sum, run) => sum + (run.bold ? weightOf(run) : 0), 0)
  const totalWeight = runs.reduce((sum, run) => sum + weightOf(run), 0)
  const bold = boldWeight > totalWeight / 2
  const { text, runOffsets } = lineText(runs)
  const isCaption = caption.test(text)
  const numbered = numberedHeading.exec(text)
  let heading: PdfLine["heading"]
  if (!isCaption && text.length <= 140) {
    if (sectionHeading.test(text)) heading = "h2"
    else if (size > bodySize * 1.12 || (numbered && bold)) heading = numbered?.[1].includes(".") ? "h3" : "h2"
  }
  return {
    text, size, bold, font: fontRun.font, bodySize, column, heading, caption: isCaption, runs, runOffsets,
    x0: runs[0].x0, x1: runs.reduce((edge, run) => Math.max(edge, run.x1), runs[0].x1),
    y0: runs.reduce((edge, run) => Math.min(edge, run.y0), runs[0].y0),
    y1: runs.reduce((edge, run) => Math.max(edge, run.y1), runs[0].y1),
    paragraphStart: false,
  }
}

function rowLines(row: Row, bodySize: number, gutter?: number): PdfLine[] {
  const { runs } = row
  if (gutter === undefined) return [makeLine(runs, bodySize)]
  const left = runs.filter(run => centerX(run) < gutter)
  const right = runs.filter(run => centerX(run) >= gutter)
  if (left.length && right.length &&
      right[0].x0 - left.reduce((edge, run) => Math.max(edge, run.x1), left[0].x1) >= 16) {
    return [makeLine(left, bodySize, 0), makeLine(right, bodySize, 1)]
  }
  const line = makeLine(runs, bodySize)
  if (line.x0 >= gutter - 8 || line.x1 <= gutter + 8) line.column = centerX(line) < gutter ? 0 : 1
  return [line]
}

function readingOrder(lines: PdfLine[], gutter?: number): PdfLine[] {
  const ordered = lines.sort(atTop)
  if (gutter === undefined) return ordered
  const result: PdfLine[] = []
  const pending: PdfLine[] = []
  function flush() {
    pending.sort((a, b) => (a.column ?? 0) - (b.column ?? 0) || atTop(a, b))
    for (const line of pending) result.push(line)
    pending.length = 0
  }
  for (const line of ordered) {
    if (line.column === undefined) {
      flush()
      result.push(line)
    } else {
      pending.push(line)
    }
  }
  flush()
  return result
}

export function layoutPages(pages: PdfPage[]): PdfLine[][] {
  const runs = pages.map(page => validRuns(page.runs))
  const bodySize = estimateBodySize(runs)
  return pages.map((page, index) => {
    const rows = makeRows(runs[index], bodySize)
    const gutter = columnGutter(rows, page.width, bodySize)
    const lines = readingOrder(rows.flatMap(row => rowLines(row, bodySize, gutter)).filter(line =>
      !pageNumber.test(line.text) || (line.y0 <= page.height - 55 && line.y1 >= 35)), gutter)
    let previous: PdfLine | undefined
    for (const line of lines) {
      line.paragraphStart = !previous || Boolean(line.heading) || line.caption ||
        line.y0 - previous.y1 > bodySize * .42 || line.x0 - previous.x0 > bodySize * .8 ||
        line.column !== previous.column || (line.size < bodySize * .9) !== (previous.size < bodySize * .9)
      previous = line.heading || line.caption ? undefined : line
    }
    return lines
  })
}
