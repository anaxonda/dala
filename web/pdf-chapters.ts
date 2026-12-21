import { escapeHtml, webUrl } from "./drivers/shared.ts"
import { layoutPages, type PdfLine, type PdfPage } from "./pdf-layout.ts"
import { joinPdfLines, preparePdfLinks, type PdfLink } from "./pdf-links.ts"
import type { Article } from "./types.ts"

interface PdfOutlineEntry {
  title: string
  page: number
  y?: number
  level: number
}

export interface PdfMetadata {
  url: string
  title?: string
  author?: string
  outline: PdfOutlineEntry[]
}

interface Heading {
  title: string
  level: number
  startsChapter: boolean
  inContents: boolean
  matchesLine: boolean
}

interface ContentsEntry {
  title: string
  id: string
  children: ContentsEntry[]
}

interface Paragraph {
  index: number
  lines: string[]
  last: PdfLine
}

const normalized = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()

export function pdfDocumentTitle(meta: Pick<PdfMetadata, "title" | "url">) {
  if (meta.title?.trim()) return meta.title.trim()
  const filename = webUrl(meta.url, meta.url)?.pathname.split("/").at(-1)
  if (!filename) return "PDF document"
  try {
    return decodeURIComponent(filename).trim() || "PDF document"
  } catch {
    return filename
  }
}

function outlineLine(lines: PdfLine[], entry: PdfOutlineEntry) {
  let matching = -1
  let distance = Infinity
  let position = 0
  let closest = Infinity
  const title = normalized(entry.title)
  const top = entry.y !== undefined && Number.isFinite(entry.y) ? entry.y : undefined
  for (const [i, line] of lines.entries()) {
    const delta = top === undefined ? i : Math.abs(line.y0 - top)
    if (normalized(line.text) === title && delta < distance) {
      matching = i
      distance = delta
    }
    if (delta < closest) {
      position = i
      closest = delta
    }
  }
  return { index: matching < 0 ? position : matching, matchesLine: matching >= 0 }
}

function pageHeadings(pages: PdfLine[][], outline: PdfOutlineEntry[], title: string) {
  const markers = pages.map(() => new Map<number, Heading[]>())
  const valid = outline.filter(entry => entry.title.trim() && Number.isInteger(entry.page) &&
    entry.page >= 0 && entry.page < pages.length && Number.isInteger(entry.level))
  const root = valid.reduce((level, entry) => Math.min(level, entry.level), Infinity)
  for (const entry of valid) {
    const { index, matchesLine } = outlineLine(pages[entry.page], entry)
    const headings = markers[entry.page].get(index) ?? []
    const level = Math.min(6, 2 + entry.level - root)
    headings.push({
      // A cover bookmark can be a production filename instead of the book title.
      title: entry.page === 0 && index === 0 && !matchesLine && /\bcover\b/i.test(entry.title)
        ? title : entry.title.trim(),
      matchesLine,
      level,
      startsChapter: level === 2 && !headings.some(heading => heading.startsChapter),
      inContents: true,
    })
    markers[entry.page].set(index, headings)
  }

  const inferred: Heading[] = []
  const documentTitle = normalized(title)
  for (const [page, lines] of pages.entries()) {
    for (const [i, line] of lines.entries()) {
      if (!line.heading || (page === 0 && normalized(line.text) === documentTitle)) continue
      if (markers[page].get(i)?.some(heading => heading.matchesLine)) continue
      const heading = {
        title: line.text.trim(), matchesLine: true, level: line.heading === "h2" ? 2 : 3,
        startsChapter: false, inContents: !valid.length,
      }
      const group = markers[page].get(i) ?? []
      group.push(heading)
      markers[page].set(i, group)
      if (heading.level === 2) inferred.push(heading)
    }
  }
  if (!valid.length && inferred.length > 1) {
    for (const heading of inferred) heading.startsChapter = true
  }
  return markers
}

function contentsHtml(entries: ContentsEntry[]): string {
  return entries.length ? `<ul>${entries.map(entry =>
    `<li><a href="#${entry.id}">${escapeHtml(entry.title)}</a>${contentsHtml(entry.children)}</li>`,
  ).join("")}</ul>` : ""
}

function continuesParagraph(previous: PdfLine, first: PdfLine, lines: PdfLine[]) {
  if (first.caption || first.size < first.bodySize * .9 || previous.size < previous.bodySize * .9) return false
  if (/[.!?;:][\s”’"\)\]]*$/.test(previous.text.trimEnd())) return false
  const margin = lines.reduce((left, line) => line.column === first.column &&
    !line.heading && !line.caption && line.size >= line.bodySize * .9 ? Math.min(left, line.x0) : left, first.x0)
  return first.x0 - margin <= first.bodySize * .4
}

export function pdfChapters(pages: PdfPage[], links: PdfLink[][], meta: PdfMetadata): Article[] {
  const title = pdfDocumentTitle(meta)
  const author = meta.author?.trim() || undefined
  const source = webUrl(meta.url, meta.url)
  const linked = preparePdfLinks(layoutPages(pages), links, pages)
  const headings = pageHeadings(linked.pages, meta.outline, title)
  const chapters: { title: string, blocks: string[] }[] = [{ title, blocks: [] }]
  const contents: ContentsEntry[] = []
  const parents: { level: number, node: ContentsEntry }[] = []
  let headingId = 0
  let chapter = chapters[0]
  let chapterHasText = false
  let hasText = false
  let paragraph: Paragraph | undefined
  let previousPageParagraph: Paragraph | undefined

  function flushParagraph() {
    if (!paragraph) return
    chapter.blocks[paragraph.index] = `<p>${joinPdfLines(paragraph.lines)}</p>`
    paragraph = undefined
  }

  function addHeading(heading: Heading, line?: PdfLine) {
    const id = `pdf-heading-${++headingId}`
    if (heading.inContents) {
      const node = { id, title: heading.title, children: [] }
      while (parents.length && parents.at(-1)!.level >= heading.level) parents.pop()
      const siblings = parents.at(-1)?.node.children ?? contents
      siblings.push(node)
      parents.push({ level: heading.level, node })
    }
    const content = line ? linked.renderLine(line) : escapeHtml(heading.title)
    if (heading.startsChapter && !/<a\s[^>]*href=/.test(content)) {
      const anchors = line ? linked.renderTargets(line) : ""
      chapter.blocks.push(`<span id="${id}"></span>${anchors}`)
    } else {
      chapter.blocks.push(`<h${heading.level} id="${id}">${content}</h${heading.level}>`)
    }
  }

  for (const [page, lines] of linked.pages.entries()) {
    let pageAnchorPlaced = false
    let sectionOpen = false
    function openSection() {
      if (sectionOpen) return
      chapter.blocks.push(pageAnchorPlaced ? "<section>" : `<section id="pdf-page-${page + 1}">`)
      pageAnchorPlaced = sectionOpen = true
    }
    for (let i = 0; i <= lines.length; i++) {
      const line = lines[i]
      const markers = headings[page].get(i) ?? []
      if (markers.length) flushParagraph()
      let consumed = false
      for (const heading of markers) {
        if (heading.startsChapter) {
          if (chapterHasText) {
            if (sectionOpen) chapter.blocks.push("</section>")
            sectionOpen = false
            chapter = { title: heading.title, blocks: [] }
            chapters.push(chapter)
            chapterHasText = false
          } else chapter.title = heading.title
        }
        openSection()
        const matched = heading.matchesLine && !consumed ? line : undefined
        addHeading(heading, matched)
        consumed ||= heading.matchesLine
        chapterHasText = true
        hasText ||= Boolean(matched)
      }
      if (!line || consumed) continue
      if (page === 0 && normalized(line.text) === normalized(title)) {
        flushParagraph()
        openSection()
        chapter.blocks.push(linked.renderTargets(line))
        continue
      }
      const continuation = i === 0 && !markers.length && previousPageParagraph &&
        continuesParagraph(previousPageParagraph.last, line, lines) ? previousPageParagraph : undefined
      if (line.paragraphStart || line.caption) flushParagraph()
      openSection()
      const text = linked.renderLine(line)
      if (line.caption) chapter.blocks.push(`<p class="caption">${text}</p>`)
      else {
        paragraph ??= continuation ?? { index: chapter.blocks.length, lines: [], last: line }
        paragraph.lines.push(text)
        paragraph.last = line
      }
      chapterHasText = hasText = true
    }
    previousPageParagraph = paragraph
    flushParagraph()
    openSection()
    chapter.blocks.push("</section>")
  }

  const notes = linked.renderNotes()
  if (notes) {
    chapter.blocks.push(notes)
    contents.push({ id: "pdf-footnotes", title: "Footnotes", children: [] })
  }
  const sourceLink = source ? `<p><a href="${escapeHtml(source.href)}">Original PDF</a></p>` : ""
  const notice = !hasText && !notes
    ? "<p>This PDF has no extractable text. It may be scanned and require OCR.</p>"
    : ""
  const nav = chapters.length > 1 || contents.length > 1 || contents[0]?.children.length || notes
    ? `<nav class="pdf-contents"><h2>Contents</h2>${contentsHtml(contents)}</nav>`
    : ""
  chapters[0].blocks.unshift(sourceLink, notice, nav)
  return chapters.map(chapter => ({
    title: chapter.title,
    url: meta.url,
    html: chapter.blocks.join(""),
    ...(author && { author }),
    ...(source && { siteName: source.hostname }),
  }))
}
