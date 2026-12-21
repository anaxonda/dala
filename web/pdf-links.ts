import type { PdfLine, PdfRun } from "./pdf-layout.ts"

export interface PdfLink {
  x0: number
  y0: number
  x1: number
  y1: number
  url?: string
  page?: number
  y?: number
}

export interface PdfLinkPage { height: number }

interface Span { start: number; end: number }
interface RunSpan extends Span { run: PdfRun; text: string }
interface LinkSpan extends Span { href?: string; page?: number; y?: number; label?: string }

interface Note {
  label: string
  page: number
  lastPage: number
  start: number
  lines: PdfLine[]
  endnote: boolean
  backrefs: string[]
}

const escape = (text: string) => text.replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
)

export function normalizePdfNoteLabel(value: string): string | undefined {
  const text = value.normalize("NFKC").trim().replace(/^[\[\]().\s]+|[\[\]().\s]+$/g, "")
  if (/^\d+$/.test(text)) return text.replace(/^0+(?=\d)/, "")
  if (/^(?:[a-z]|[ivxlcdm]{1,8}|[*†‡§¶‗]+)$/i.test(text)) return text.toLowerCase()
}

function runSpans(line: PdfLine): RunSpan[] {
  let cursor = 0
  return line.runs.flatMap((run, i) => {
    const text = run.text.trim().replace(/\s+/g, " ")
    if (!text) return []
    const start = line.runOffsets?.[i] ?? line.text.indexOf(text, cursor)
    if (start < 0 || line.text.slice(start, start + text.length) !== text) return []
    cursor = start + text.length
    return [{ start, end: cursor, text, run }]
  })
}

function marker(line: PdfLine, runs: readonly RunSpan[], plain = false) {
  const first = runs[0]
  if (first && first.run.size < line.size * .85) {
    const label = normalizePdfNoteLabel(first.text)
    if (label) {
      let end = first.end
      while (/\s/.test(line.text.charAt(end))) end++
      return { label, end }
    }
  }
  const text = line.text.trimStart()
  const token = /^(\[(?:\d{1,4}|[A-Za-z]{1,8}|[*†‡§¶]+)\]|(?:\d{1,4}|[ivxlcdm]{1,8}|[A-Za-z]|[*†‡§¶‗]+)[.)]?)/i.exec(text.normalize("NFKC"))?.[0]
  if (!token) return
  const label = normalizePdfNoteLabel(token)
  if (!label) return
  let end = 0
  while (end < text.length && text.slice(0, end).normalize("NFKC").length < token.length) end++
  if (text.slice(0, end).normalize("NFKC") !== token) return
  end += line.text.length - text.length
  const symbolic = /^[*†‡§¶‗]/.test(token)
  if (!(symbolic || (plain && (/^\[|[.)]$/.test(token) || /^\s/.test(line.text.slice(end)))))) return
  while (/\s/.test(line.text.charAt(end))) end++
  return { label, end }
}

function annotationSpan(runs: readonly RunSpan[], annotation: PdfLink): Span | undefined {
  const left = Math.min(annotation.x0, annotation.x1) - .5
  const right = Math.max(annotation.x0, annotation.x1) + .5
  const top = Math.min(annotation.y0, annotation.y1) - .5
  const bottom = Math.max(annotation.y0, annotation.y1) + .5
  let start = Infinity
  let end = -Infinity
  for (const { run, text, start: offset } of runs) {
    const y = (run.y0 + run.y1) / 2
    if (y < top || y > bottom || run.x0 > right || run.x1 < left) continue
    // PDF.js reports a total run advance rather than individual glyph bounds.
    const characters = Array.from(text)
    const advance = (run.x1 - run.x0) / characters.length
    let position = offset
    for (const [index, character] of characters.entries()) {
      const x = run.x0 + advance * (index + .5)
      if (x >= left && x <= right && !/\s/.test(character)) {
        start = Math.min(start, position)
        end = Math.max(end, position + character.length)
      }
      position += character.length
    }
  }
  if (end > start) return { start, end }
}

function safeHref(url: string | undefined): string | undefined {
  if (!url) return
  try {
    const target = new URL(url)
    if (["http:", "https:", "mailto:", "tel:", "ftp:"].includes(target.protocol)) return target.href
  } catch { /* Ignore malformed URI actions. */ }
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end
}

function detachedMarker(line: PdfLine, next: PdfLine | undefined, bodySize: number) {
  if (!next || line.size >= next.size * .85 || next.x0 < line.x1 - 2 ||
      next.x0 - line.x1 > bodySize || Math.abs(next.y0 - line.y0) >= next.size * .6) return
  const label = normalizePdfNoteLabel(line.text)
  if (label) return { label, end: line.text.length }
}

function raisedReferences(line: PdfLine, runs: readonly RunSpan[], links: readonly LinkSpan[]): LinkSpan[] {
  const baseline = Math.max(...runs.filter(({ run }) => run.size >= line.size * .83).map(({ run }) => run.y1))
  const raised: Span[] = []
  let previous: RunSpan | undefined
  for (const span of runs) {
    const { run, text, start, end } = span
    if (run.size >= line.size * .83 || run.y1 >= baseline - line.size * .12 ||
        /math|cmmi|cmsy|cmex|symbol/i.test(run.font) || !/^[\d*†‡§¶‗A-Za-z]+$/.test(text.normalize("NFKC"))) {
      previous = undefined
      continue
    }
    if (previous && previous.end === start && run.x0 - previous.run.x1 <= line.size * .5) {
      raised[raised.length - 1].end = end
    } else raised.push({ start, end })
    previous = span
  }
  return raised.flatMap(span => {
    if (links.some(link => overlaps(link, span))) return []
    const label = normalizePdfNoteLabel(line.text.slice(span.start, span.end))
    const preceding = line.text.slice(0, span.start).trimEnd()
    return label && /(?:\p{L}{2,}[.,;:!?)]?|[.!?])$/u.test(preceding) ? [{ ...span, label }] : []
  })
}

export function joinPdfLines(parts: readonly string[]): string {
  return parts.join(" ").replace(/([\p{L}\p{N}])-\s+((?:<a id="pdf-target-[\d-]+"><\/a>\s*)*)(?=\p{Ll})/gu, "$1$2")
}

export function preparePdfLinks(
  pages: readonly (readonly PdfLine[])[],
  annotations: readonly (readonly PdfLink[])[],
  metrics: readonly PdfLinkPage[] = [],
) {
  const positions = new Map<PdfLine, { page: number; index: number }>()
  const runs = new Map<PdfLine, RunSpan[]>()
  const explicit = new Map<PdfLine, LinkSpan[]>()
  const incoming = new Map<number, { label: string; y: number }[]>()
  const targets = new Map<PdfLine, string>()
  const notes: Note[] = []
  const omitted = new Set<PdfLine>()
  const noteHeadings = new Set<PdfLine>()
  const refs = new Map<PdfLine, (LinkSpan & { refId?: string })[]>()

  // Index every annotation before reflow so forward destinations can help
  // identify bottom notes even when they are set in body-sized type.
  for (const [page, lines] of pages.entries()) {
    for (const [index, line] of lines.entries()) {
      positions.set(line, { page, index })
      const spans = runSpans(line)
      runs.set(line, spans)
      const links: LinkSpan[] = []
      for (const annotation of annotations[page] ?? []) {
        if (Math.max(annotation.y0, annotation.y1) + .5 < line.y0 ||
            Math.min(annotation.y0, annotation.y1) - .5 > line.y1) continue
        const href = safeHref(annotation.url)
        const destination = annotation.page
        const local = !annotation.url && destination !== undefined &&
          Number.isInteger(destination) && destination >= 0 && destination < pages.length
        if (!href && !local) continue
        const span = annotationSpan(spans, annotation)
        if (!span) continue
        if (href) links.push({ ...span, href })
        else {
          const y = Number.isFinite(annotation.y) && annotation.y! >= 0 ? annotation.y : undefined
          const label = normalizePdfNoteLabel(line.text.slice(span.start, span.end))
          links.push({ ...span, page: destination, y, label })
          if (label && y !== undefined) {
            const markers = incoming.get(destination!) ?? []
            markers.push({ label, y })
            incoming.set(destination!, markers)
          }
        }
      }
      explicit.set(line, links)
    }
  }

  function tokenAt(line: PdfLine, plain = false) {
    return marker(line, runs.get(line)!, plain)
  }

  function newNote(label: string, start: number, page: number, endnote: boolean): Note {
    const note = { label, start, page, lastPage: page, lines: [], endnote, backrefs: [] }
    notes.push(note)
    return note
  }

  function append(note: Note, line: PdfLine, page: number) {
    note.lines.push(line)
    note.lastPage = page
    omitted.add(line)
  }

  function splitBottom(page: number, lines: PdfLine[], previous?: Note): Note | undefined {
    const height = metrics[page]?.height ?? Math.max(...lines.map(line => line.y1))
    const bodySize = Math.max(...lines.map(line => line.bodySize || line.size))
    const continuation = previous?.lastPage === page - 1
    const caption = (line: PdfLine) => line.caption || /^(?:Fig(?:ure)?\.?|Table|Notes?|Sources?)\s*(?:[\d:.]|$)/i.test(line.text)
    function bottomToken(index: number, plain: boolean) {
      const line = lines[index]
      const token = tokenAt(line, plain)
      if (token) return token
      // A leading superscript can form its own row when the adjacent note
      // text is already smaller than the main document body.
      return detachedMarker(line, lines[index + 1], bodySize)
    }
    const targeted = (line: PdfLine, index: number) => {
      const token = bottomToken(index, true)
      return token && (incoming.get(page) ?? []).some(target =>
        target.label === token.label && target.y >= line.y0 - 12 && target.y <= line.y1 + 12,
      )
    }
    function noteEnd(start: number) {
      const footer = lines.findIndex((line, i) => i > start && line.y0 > height * .9 &&
        line.y0 - lines[i - 1].y1 > bodySize * 2 && !bottomToken(i, false) && !targeted(line, i))
      return footer < 0 ? lines.length : footer
    }
    const start = lines.findIndex((line, index) => {
      if (caption(line)) return false
      const before = lines[index - 1]
      const bottom = line.y0 >= height * .65
      const sameSize = bottom && targeted(line, index) &&
        !lines.slice(0, index).some(prior => /^(?:References|Bibliography|Works cited)\s*$/i.test(prior.text))
      const plain = bottom && line.size < bodySize * .8 && bottomToken(index, true)
      const raised = line.size < bodySize * .94 && bottomToken(index, false)
      const continued = continuation && bottom && line.size < bodySize * .89 &&
        (!before || line.y0 - before.y1 > bodySize)
      if (!sameSize && !plain && !raised && !continued) return false
      return lines.slice(index, noteEnd(index)).every(later => !caption(later) && later.size < bodySize * (sameSize ? 1.04 : .94))
    })
    if (start < 0) return previous
    let current = continuation ? previous : undefined
    const end = noteEnd(start)
    for (let index = start; index < end; index++) {
      const line = lines[index]
      const token = bottomToken(index, (index === start && !continuation) || Boolean(targeted(line, index)))
      if (token) current = newNote(token.label, token.end, page, false)
      if (!current) current = newNote("*", 0, page, false)
      append(current, line, page)
    }
    return current
  }

  let activeEndnote: Note | undefined
  let inEndnotes = false
  const previousByColumn = new Map<number | undefined, Note>()
  for (const [page, lines] of pages.entries()) {
    const columns = new Map<number | undefined, PdfLine[]>()
    for (const [index, line] of lines.entries()) {
      const size = line.bodySize || line.size
      const heading = /^(?:endnotes|footnotes|notes)(?:\s+to\s+(?:chapter|section)\b.*)?$/i.test(line.text.trim())
      if (!line.caption && heading && (line.size > size * 1.1 ||
          lines.slice(index + 1, index + 8).some(later => tokenAt(later, true)))) {
        inEndnotes = true
        activeEndnote = undefined
        omitted.add(line)
        noteHeadings.add(line)
        continue
      }
      if (inEndnotes) {
        const token = tokenAt(line, true)
        if (token) activeEndnote = newNote(token.label, token.end, page, true)
        else if (line.heading || line.size > size * 1.12) {
          inEndnotes = false
          activeEndnote = undefined
        }
        if (activeEndnote) {
          append(activeEndnote, line, page)
          continue
        }
      }
      // A wide note body can span the gutter while its tiny marker sits
      // entirely inside one column. Keep the adjacent pair together.
      const next = lines[index + 1]
      const column = detachedMarker(line, next, size) ? next.column : line.column
      const group = columns.get(column) ?? []
      group.push(line)
      columns.set(column, group)
    }
    // Journals link citations and affiliations with the same superscript
    // geometry as notes. Keep dense lists in place and use their PDF jumps.
    const bibliography = lines.filter(line => /^\[\s*\d+\s*\]/.test(line.text)).length >= 3
    const affiliations = lines.filter(line => /\b(?:universit\p{L}*|institut\p{L}*|laborator\p{L}*|college|department|centre|INFN)\b/iu.test(line.text)).length >= 3 &&
      lines.filter(line => /^\d+\s*\p{L}/u.test(line.text) || /^\d+$/.test(line.text)).length >= 3
    if (bibliography || affiliations) {
      previousByColumn.clear()
      continue
    }
    for (const [column, group] of columns) {
      const note = splitBottom(page, group, previousByColumn.get(column))
      if (note) previousByColumn.set(column, note)
    }
  }

  notes.sort((a, b) => a.page - b.page || positions.get(a.lines[0])!.index - positions.get(b.lines[0])!.index)
  const notesByLabel = new Map<string, Note[]>()
  const prefixes = new Map<PdfLine, number>()
  for (const note of notes) {
    const matching = notesByLabel.get(note.label) ?? []
    matching.push(note)
    notesByLabel.set(note.label, matching)
    prefixes.set(note.lines[0], note.start)
  }
  const noteNumbers = new Map(notes.map((note, index) => [note, index + 1]))

  function matchingNote(link: LinkSpan, line: PdfLine, page: number): Note | undefined {
    if (!link.label) return
    const distance = (note: Note) => Math.abs(note.page - page)
    const score = (note: Note) => {
      if (link.page === undefined) return distance(note) * 1_000 + Math.abs(note.lines[0].x0 - line.x0)
      if (link.y === undefined) return 0
      const lines = note.lines.filter(candidate => positions.get(candidate)?.page === link.page)
      return Math.min(...lines.map(candidate => Math.abs(candidate.y0 - link.y!)))
    }
    const matches = (notesByLabel.get(link.label) ?? []).filter(note => {
      if (link.page === undefined) return distance(note) <= 1 || note.endnote
      return link.page >= note.page && link.page <= note.lastPage && score(note) <= 35
    }).sort((a, b) => score(a) - score(b))
    if (link.page === undefined && matches.length > 1 && distance(matches[0]) > 1) return
    if (matches.length > 1 && Math.abs(score(matches[0]) - score(matches[1])) < 1) return
    return matches[0]
  }

  function destination(link: LinkSpan, source: PdfLine): string {
    const page = link.page!
    if (link.y === undefined || !pages[page].length) return `#pdf-page-${page + 1}`
    const score = (line: PdfLine) => Math.abs(line.y0 - link.y!) + Math.abs(line.x0 - source.x0) * .04
    let target = pages[page][0]
    for (const line of pages[page]) {
      if (score(line) < score(target)) target = line
    }
    if (noteHeadings.has(target)) return notes.length ? "#pdf-footnotes" : `#pdf-page-${page + 1}`
    const id = `pdf-target-${page + 1}-${positions.get(target)!.index + 1}`
    targets.set(target, id)
    return "#" + id
  }

  for (const [line, { page }] of positions) {
    const annotations = explicit.get(line)!
    const inferred = raisedReferences(line, runs.get(line)!, annotations)
    const accepted: (LinkSpan & { refId?: string })[] = []
    const spans = [...annotations, ...inferred].sort((a, b) => a.start - b.start || b.end - a.end)
    for (const span of spans) {
      if (span.end <= (prefixes.get(line) ?? 0)) continue
      if (accepted.length && overlaps(accepted[accepted.length - 1], span)) continue
      const note = matchingNote(span, line, page)
      if (note && !note.lines.includes(line)) {
        const number = noteNumbers.get(note)!
        const refId = `pdf-note-ref-${number}-${note.backrefs.length + 1}`
        note.backrefs.push(refId)
        accepted.push({ ...span, refId, href: `#pdf-note-${number}` })
      } else if (span.href || span.page !== undefined) {
        accepted.push({ ...span, href: span.href ?? destination(span, line) })
      }
    }
    if (accepted.length) refs.set(line, accepted)
  }

  function targetAnchor(line: PdfLine): string {
    const target = targets.get(line)
    return target ? `<a id="${target}"></a>` : ""
  }

  function renderTargets(line: PdfLine): string {
    const backlinks = (refs.get(line) ?? []).flatMap(span => span.refId ? [`<a id="${span.refId}"></a>`] : [])
    return targetAnchor(line) + backlinks.join("")
  }

  function renderLine(line: PdfLine, start = 0): string {
    let html = targetAnchor(line)
    let cursor = start
    for (const span of refs.get(line) ?? []) {
      if (span.end <= start) continue
      const from = Math.max(start, span.start)
      const text = escape(line.text.slice(from, span.end))
      const href = escape(span.href!)
      html += escape(line.text.slice(cursor, from))
      if (span.refId) html += `<sup class="pdf-note-ref"><a id="${span.refId}" href="${href}">${text}</a></sup>`
      else html += `<a${span.page === undefined ? "" : ' class="pdf-internal-link"'} href="${href}">${text}</a>`
      cursor = span.end
    }
    return html + escape(line.text.slice(cursor))
  }

  function renderNotes(): string {
    if (!notes.length) return ""
    const contents = notes.map((note, index) => {
      const body = joinPdfLines(note.lines.map((line, i) => renderLine(line, i ? 0 : note.start)))
      const references = note.backrefs.length ? note.backrefs : [`pdf-page-${note.page + 1}`]
      const back = references.map(id => ` <a href="#${id}" class="pdf-note-backref">↩</a>`).join("")
      return `<p id="pdf-note-${index + 1}" class="pdf-footnote"><strong>${escape(note.label)}.</strong> ${body}${back}</p>`
    }).join("")
    return `<section id="pdf-footnotes" class="pdf-footnotes"><h2>Footnotes</h2>${contents}</section>`
  }

  return { pages: pages.map(page => page.filter(line => !omitted.has(line))), renderLine, renderTargets, renderNotes }
}
