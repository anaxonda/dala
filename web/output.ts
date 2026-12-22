import { translationCss } from "./bilingual.ts"
import JSZip from "jszip"
import { escapeHtml } from "./drivers/shared.ts"
import { imageForPrint } from "./media.ts"
import { sanitizeFragment, serializeWorkerHtml } from "./worker-sanitize.ts"

export type PdfPageSize = "letter" | "a4" | "ereader"

const pageStyles: Record<PdfPageSize, { size: string; margin: string; imageHeight: string; figureHeight: string }> = {
  letter: { size: "letter", margin: "0.7in 0.65in", imageHeight: "8.5in", figureHeight: "5in" },
  a4: { size: "A4", margin: "18mm 16mm", imageHeight: "225mm", figureHeight: "130mm" },
  ereader: { size: "90mm 120mm", margin: "5mm", imageHeight: "104mm", figureHeight: "60mm" },
}

export function printCss(size: PdfPageSize = "letter"): string {
  return bookPrintCss(size)
}

function bookPrintCss(size: PdfPageSize, title?: string): string {
  const paper = pageStyles[size] ?? pageStyles.letter
  const small = size === "ereader"
  const header = title === undefined ? "" : `@top-center { content: "${runningHeader(size, title)}"; ${marginFont(size)} }`
  // the look of Dala's own PDFs: a serif page, quiet details and captions, page numbers in the corner
  return `
    @page { size:${paper.size}; margin:${paper.margin};
      ${header}
      @bottom-right { content: counter(page) " / " counter(pages); ${marginFont(size)} }
    }
    body { margin: 0; font: ${small ? "10pt/1.32" : "11pt/1.5"} ${printFont}; color: #111; background: #fff; }
    h1,h2,h3,h4,h5,h6 { break-after: avoid; break-inside: avoid; overflow-wrap: anywhere; line-height: 1.25; margin: .9em 0 .35em; }
    h1 { font-size: 1.45em; line-height: 1.18; margin: 0 0 .55em; }
    h2 { font-size: 1.2em; margin: 1.05em 0 .45em; }
    p { margin: 0 0 .7em; }
    p, li, blockquote, pre { orphans: 2; widows: 2; overflow-wrap: anywhere; }
    ul, ol { margin: .25em 0 .85em; padding-inline-start: 1.35em; }
    li { margin-bottom: .28em; }
    a { overflow-wrap: anywhere; color: #1b4f8f; }
    hr { border: 0; border-top: 1px solid #d6d6d6; margin: 1em 0; }
    pre { white-space: pre-wrap; background: #f0f0f0; padding: .7em; font-size: .9em; }
    img { max-width: 100%; max-height: ${paper.imageHeight}; width: auto; height: auto; }
    figure { margin: 1em 0 .75em; break-inside: avoid; text-align: center; }
    figure img { max-height: ${paper.figureHeight}; }
    figure img.print-tall { max-height: calc(${paper.imageHeight} - ${small ? "15mm" : "1in"}); }
    figcaption, .image-caption { margin: .25em auto .4em; max-width: 92%; font-size: .82em; line-height: 1.25; font-style: italic; text-align: center; color: #555; }
    figure p.bitextual-inline-translation, figure span.bitextual-inline-translation { margin: .2em auto .6em; padding: 0; border: 0; max-width: 92%; font-size: .82em; line-height: 1.25; text-align: center; color: #666; }
    .post-meta { border: solid #d8d8d8; border-width: 1px 0; padding: .35em 0; margin: 0 0 1em; font-size: .78em; line-height: 1.25; color: #555; }
    .post-meta p { margin: .18em 0; }
    .post-meta a { color: #444; }
    .post-meta + hr, .dala-saved-meta { display: none; }
    blockquote { margin: .85em 0; padding-inline-start: .85em; border-inline-start: 3px solid #bbb; color: #333; }
    table { width: 100%; table-layout: fixed; overflow-wrap: anywhere; }
    section.print-chapter { break-before: page; }
    .print-contents ol { padding-inline-start: 1.5em; }
    .print-contents li { margin-block: .45em; break-inside: avoid; }
    .print-contents a { color: #111; text-decoration: none; }
    .comments ol { list-style: none; padding-left: 1em; }
    .comments > ol { padding-left: 0; }
    .comments li { margin-block: .75em; }
    .comments ol ol { border-left: 1px solid #aaa; }
    .nav-btn { min-width: 1.4em; display: inline-block; text-align: center; }
    .nav-btn.ghost { visibility: hidden; }
    ${translationCss}
    p.bitextual-inline-translation { break-before: avoid; }
  `
}

const printFont = '"Noto Serif", Georgia, serif'
const marginFont = (size: PdfPageSize) => `font: ${size === "ereader" ? "7pt" : "8pt"} ${printFont}; color: #777;`

/** A picture clearly taller than wide (a chart, a page) may use most of the paper's height. */
function isTall(bytes: Uint8Array, type: string): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (type === "image/png" && bytes.length > 24) return view.getUint32(20) > view.getUint32(16) * 1.2
  if (type === "image/gif" && bytes.length > 10) return view.getUint16(8, true) > view.getUint16(6, true) * 1.2
  if (type !== "image/jpeg") return false
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1]!
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return view.getUint16(at + 5) > view.getUint16(at + 7) * 1.2
    }
    at += 2 + view.getUint16(at + 2)
  }
  return false
}

function runningHeader(size: PdfPageSize, title: string, chapter?: string): string {
  const limit = size === "ereader" ? 38 : 76
  const shorten = (text: string, width: number) => {
    const chars = Array.from(text)
    return chars.length > width ? chars.slice(0, width - 1).join("").trimEnd() + "…" : text
  }
  const header = chapter && chapter !== title
    ? shorten(title, limit / 2 - 2) + " · " + shorten(chapter, limit / 2 - 1)
    : shorten(title, limit)
  // Escape CSS strings as well as the raw HTML style-element end tag.
  return header.replace(/["\\<>\x00-\x1f\x7f]/g, char => "\\" + char.charCodeAt(0).toString(16) + " ")
}

/** Build a print document from a book produced by makeBook. */
const localName = (element: Element) => element.tagName.toLowerCase().replace(/^.*:/, "")
const wordsOf = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, " ").trim() ?? ""

interface TocEntry { title: string; path: string; anchor: string; depth: number }

/** The book's own table of contents: its nav page, or an EPUB 2 book's NCX. */
async function tableOfContents(zip: JSZip, parser: DOMParser, items: Element[], opfPath: string): Promise<TocEntry[]> {
  const entries: TocEntry[] = []
  const add = (title: string, href: string | null | undefined, depth: number, from: string) => {
    if (!title || !href) return
    const [file = "", anchor = ""] = href.split("#", 2)
    let id = anchor
    try { id = decodeURIComponent(anchor) } catch { /* as written */ }
    entries.push({ title, path: file ? resolvePath(from, file) : from, anchor: id, depth })
  }
  const read = async (item: Element | undefined) => {
    const path = item && resolvePath(opfPath, item.getAttribute("href") ?? "")
    const text = path && await zip.file(path)?.async("string")
    return text ? { path, text } : undefined
  }
  const page = await read(items.find(item => item.getAttribute("properties")?.split(/\s+/).includes("nav")))
  if (page) {
    const navs = Array.from(parser.parseFromString(closedTags(page.text), "text/html").querySelectorAll("nav"))
    const nav = navs.find(nav => nav.getAttribute("epub:type")?.split(/\s+/).includes("toc")) ?? navs[0]
    const walk = (list: Element, depth: number) => {
      for (const item of list.children) {
        if (localName(item) !== "li") continue
        const link = Array.from(item.children).find(child => localName(child) === "a")
        add(wordsOf(link), link?.getAttribute("href"), depth, page.path)
        for (const child of item.children) if (localName(child) === "ol") walk(child, depth + 1)
      }
    }
    const list = nav?.querySelector("ol")
    if (list) walk(list, 0)
  }
  if (entries.length) return entries
  const ncx = await read(items.find(item => item.getAttribute("media-type") === "application/x-dtbncx+xml"))
  if (ncx) {
    const walk = (parent: Element, depth: number) => {
      for (const point of parent.children) {
        if (localName(point) !== "navpoint") continue
        const child = (name: string) => Array.from(point.children).find(element => localName(element) === name)
        add(wordsOf(child("navlabel")), child("content")?.getAttribute("src"), depth, ncx.path)
        walk(point, depth + 1)
      }
    }
    const map = Array.from(parser.parseFromString(ncx.text, "application/xml").querySelectorAll("*"))
      .find(element => localName(element) === "navmap")
    if (map) walk(map, 0)
  }
  return entries
}

export async function renderPrintHtml(bytes: ArrayBuffer, size: PdfPageSize = "letter", stylesheetUrl?: string): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const parser = new DOMParser()
  // any EPUB, not only Dala's own: container.xml says where the package file is
  const container = await zip.file("META-INF/container.xml")?.async("string")
  const rootfile = container && /<(?:[\w-]+:)?rootfile\b[^>]*?\bfull-path\s*=\s*(["'])(.+?)\1/.exec(container)?.[2]
  const opfPath = rootfile ? resolvePath("", rootfile) : "book.opf"
  const opf = await zip.file(opfPath)?.async("string")
  if (!opf) throw new Error("This book is unavailable for printing.")
  const pkg = parser.parseFromString(opf, "application/xml")
  const named = (name: string) => Array.from(pkg.querySelectorAll("*")).filter(element => element.tagName.toLowerCase().replace(/^.*:/, "") === name)
  const items = named("item")
  const manifest = new Map(items.filter(item => !item.getAttribute("properties")?.split(/\s+/).includes("nav"))
    .map(item => [item.getAttribute("id") ?? "", resolvePath(opfPath, item.getAttribute("href") ?? "")]))
  const imageTypes = new Map(items.filter(item =>
    /^image\/(?:jpe?g|png|gif|webp|svg\+xml)$/.test(item.getAttribute("media-type") ?? ""))
    .map(item => [resolvePath(opfPath, item.getAttribute("href") ?? ""), item.getAttribute("media-type")!.replace("jpg", "jpeg")]))
  const paths = named("itemref").map(ref => manifest.get(ref.getAttribute("idref") ?? ""))
    .filter((path): path is string => Boolean(path))
  if (!paths.length) throw new Error("This book has no printable chapters.")
  const sections = new Map(paths.map((path, index) => [path, `chapter-${index + 1}`]))
  const doc = parser.parseFromString("<html><head></head><body></body></html>", "text/html")
  const title = named("title")[0]?.textContent?.replace(/\s+/g, " ").trim() || "Dala"
  const csp = doc.createElement("meta")
  csp.setAttribute("http-equiv", "Content-Security-Policy")
  // Firefox resolves 'self' against about:srcdoc in the frame’s own policy.
  const styles = stylesheetUrl ? new URL(stylesheetUrl).origin : "'unsafe-inline'"
  csp.setAttribute("content", `default-src 'none'; style-src ${styles}; img-src data:; base-uri 'none'; form-action 'none'`)
  doc.head.prepend(csp)
  if (stylesheetUrl) {
    const link = doc.createElement("link")
    link.setAttribute("rel", "stylesheet")
    link.setAttribute("href", stylesheetUrl)
    doc.head.append(link)
  }
  const contents = doc.createElement("nav")
  contents.className = "print-contents"
  contents.setAttribute("aria-label", "Contents")
  const heading = doc.createElement("h1")
  heading.textContent = title
  const label = doc.createElement("h2")
  label.textContent = "Contents"
  const entries = doc.createElement("ol")
  contents.append(heading, label, entries)
  doc.body.append(contents)
  const toc = await tableOfContents(zip, parser, items, opfPath)
  let unnamed = false
  const chapterRules: string[] = []
  const imageCache = new Map<string, string>()
  const tall = new Set<string>()
  for (const [path, id] of sections) {
    const text = await zip.file(path)?.async("string")
    const body = text && chapterBody(parser, text)
    if (!body) throw new Error("A chapter is unavailable for printing.")
    const fragment = sanitizeFragment(closedTags(plainPictures(body.innerHTML)), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["base", "link", "meta", "style", "iframe", "form", "input", "button", "audio", "video", "source", "track"],
      FORBID_ATTR: ["style", "srcset", "autofocus", "ping"],
    })
    if (!fragment) throw new Error("Could not prepare a chapter for printing.")
    // an empty page (a blank between parts) needs no sheet of paper
    // (the worker's parser gives a fragment no textContent of its own)
    const words = Array.from(fragment.childNodes, node => node.textContent ?? "").join("")
    if (!words.trim() && !fragment.querySelector("img")) continue
    const titled = fragment.querySelector("h1,h2,h3")?.cloneNode(true) as Element | undefined
    for (const br of titled?.querySelectorAll("br") ?? []) br.replaceWith(" ")
    const named = wordsOf(titled) || toc.find(entry => entry.path === path)?.title
    if (!named) unnamed = true
    const chapterTitle = named || `Chapter ${entries.children.length + 1}`
    const entry = doc.createElement("li")
    const anchor = doc.createElement("a")
    anchor.setAttribute("href", "#" + id)
    anchor.textContent = chapterTitle
    entry.append(anchor)
    entries.append(entry)
    if (!stylesheetUrl) {
      const page = "dala-" + id
      chapterRules.push(`
        section.print-chapter#${id} { page: ${page}; }
        @page ${page} { @top-center { content: "${runningHeader(size, title, chapterTitle)}"; ${marginFont(size)} } }
      `)
    }
    for (const element of fragment.querySelectorAll("[id]")) element.id = `${id}-${element.id}`
    for (const link of fragment.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href")!
      if (/^(?:https?:\/\/|mailto:)/i.test(href)) continue
      const [file, anchor] = href.split("#", 2)
      const section = sections.get(file ? resolvePath(path, file) : path)
      if (section) link.setAttribute("href", "#" + (anchor ? `${section}-${anchor}` : section))
      else link.removeAttribute("href")
    }
    for (const image of fragment.querySelectorAll("img")) {
      const src = resolvePath(path, image.getAttribute("src") ?? "")
      const type = imageTypes.get(src)
      const file = type && zip.file(src)
      if (!file || !type) {
        image.replaceWith(image.alt)
        continue
      }
      let data = imageCache.get(src)
      if (!data) {
        const packaged = new Uint8Array(await file.async("uint8array"))
        const printing = await imageForPrint({ type, extension: type.slice(6), bytes: packaged })
        // JSZip already exposes a fast base64 conversion for unmodified assets.
        const base64 = printing.bytes === packaged ? await file.async("base64") : encodeBase64(printing.bytes)
        if (isTall(printing.bytes, printing.type)) tall.add(src)
        data = `data:${printing.type};base64,${base64}`
        imageCache.set(src, data)
      }
      image.src = data
      if (tall.has(src)) image.classList.add("print-tall")
    }
    const section = doc.createElement("section")
    section.className = "print-chapter"
    section.id = id
    section.append(fragment)
    doc.body.append(section)
  }
  // several chapters can share one file, and some files (a cover, a title page)
  // have no name: then the book's own contents list is better than one line a file
  const ids = new Set(Array.from(doc.querySelectorAll(".print-chapter, .print-chapter [id]"), element => element.id))
  const listed = toc.flatMap(({ title, path, anchor, depth }) => {
    const section = sections.get(path)
    if (!section || !ids.has(section)) return []
    const place = `${section}-${anchor}`
    return [{ title, depth, target: anchor && ids.has(place) ? place : section }]
  })
  if (listed.length && (unnamed || listed.length > entries.children.length)) {
    entries.replaceChildren()
    const lists = [{ depth: 0, list: entries as Element }]
    for (const { title, depth, target } of listed) {
      while (lists.length > 1 && lists.at(-1)!.depth > depth) lists.pop()
      const last = lists.at(-1)!
      if (depth > last.depth && last.list.lastElementChild) {
        const list = doc.createElement("ol")
        last.list.lastElementChild.append(list)
        lists.push({ depth, list })
      }
      const entry = doc.createElement("li")
      const link = doc.createElement("a")
      link.setAttribute("href", "#" + target)
      link.textContent = title
      entry.append(link)
      lists.at(-1)!.list.append(entry)
    }
  }
  // a list of one entry is no help: the book starts with its own first page
  const parts = doc.querySelectorAll(".print-chapter")
  let running: string | undefined = title
  let rules = chapterRules.join("")
  if (entries.querySelectorAll("li").length < 2) {
    const first = parts[0]?.querySelector("h1,h2,h3")
    if (first) contents.remove()
    else contents.replaceWith(heading)
    rules += "section.print-chapter#" + parts[0]?.id + " { break-before: auto; }"
    // one article whose heading is the title needs no running title; one chapter of a book does
    if (parts.length < 2) {
      rules = "section.print-chapter { break-before: auto; }"
      if (!first || wordsOf(first) === title) running = undefined
    }
  }
  if (!stylesheetUrl) {
    const style = doc.createElement("style")
    style.textContent = bookPrintCss(size, running) + rules
    doc.head.append(style)
  }
  const body = globalThis.window?.document ? doc.body.outerHTML : serializeWorkerHtml(doc.body)
  return `<!doctype html><html><head><meta charset="utf-8">${doc.head.innerHTML}<title>${escapeHtml(title)}</title></head>${body}</html>`
}

/** A file's path inside the EPUB, from a link in the file at `from`. */
function resolvePath(from: string, href: string): string {
  let path = href.split(/[?#]/)[0]!
  try { path = decodeURIComponent(path) } catch { /* a bare % stays as it is */ }
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1)
  for (const part of path.split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return parts.join("/")
}

function chapterBody(parser: DOMParser, text: string): Element | null {
  const strict = parser.parseFromString(text, "application/xhtml+xml")
  // malformed XHTML (an undeclared &nbsp;, an unclosed tag) is read as a browser reads HTML
  if (strict.querySelector("parsererror") || !strict.querySelector("body")) {
    return parser.parseFromString(text, "text/html").querySelector("body")
  }
  return strict.querySelector("body")
}

const voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "))
/** XHTML's <i/> is an empty element, but HTML would read it as opening italics for all that follows. */
function closedTags(html: string): string {
  return html.replace(/<([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*?)\s*\/>/gi, (tag, name: string, attributes: string) =>
    voidTags.has(name.toLowerCase()) ? tag : `<${name}${attributes}></${name}>`)
}

/** Covers are often an SVG around one picture; keep the picture. */
function plainPictures(html: string): string {
  return html.replace(/<(?:svg:)?svg\b[\s\S]*?<\/(?:svg:)?svg>/gi, svg => {
    const picture = /<(?:svg:)?image\b[^>]*?\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/i.exec(svg)?.[2]
    return picture ? `<img src="${picture}" alt=""/>` : svg
  })
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

export async function printBook(bytes: ArrayBuffer, size?: PdfPageSize): Promise<void> {
  const source = await renderPrintHtml(bytes, size)
  const frame = document.createElement("iframe")
  frame.title = "Print book"
  frame.setAttribute("sandbox", "allow-same-origin allow-modals")
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;left:-10000px;width:800px;height:1100px;border:0"
  const loaded = new Promise<void>((resolve, reject) => {
    frame.addEventListener("load", () => resolve(), { once: true })
    frame.addEventListener("error", () => reject(new Error("Could not open the print view.")), { once: true })
  })
  frame.srcdoc = source
  document.body.append(frame)
  let restoreTitle = () => {}
  try {
    await loaded
    const view = frame.contentWindow
    if (!view?.document.querySelector(".print-chapter")) throw new Error("Could not open the print view.")
    if (!("CSSMarginRule" in view)) await paginatePrintView(view)
    const originalTitle = document.title
    const printTitle = view.document.title
    document.title = printTitle
    restoreTitle = () => {
      if (document.title === printTitle) document.title = originalTitle
    }
    view.addEventListener("afterprint", () => {
      restoreTitle()
      frame.remove()
    }, { once: true })
    view.focus()
    view.print()
  } catch (error) {
    restoreTitle()
    frame.remove()
    throw error
  }
}

async function paginatePrintView(view: Window): Promise<void> {
  const { document } = view
  const style = document.querySelector("style")
  if (!style?.textContent) return
  const content = document.createDocumentFragment()
  while (document.body.firstChild) content.append(document.body.firstChild)
  style.remove()
  try {
    const url = new URL("./print-pagination.js", location.href).href
    const { createPreviewer } = await import(url)
    // A synthetic stylesheet URL identifies the inline CSS to Paged.js.
    // No request to this URL is needed.
    await createPreviewer(view).preview(content, [{ [url]: style.textContent }], document.body)
    if (!document.querySelector(".pagedjs_page .print-chapter")) throw new Error("No print pages were generated.")
  } catch {
    // Retain the browser's own chapter pagination if the polyfill fails.
    for (const generated of document.querySelectorAll("style")) generated.remove()
    document.head.append(style)
    document.body.replaceChildren(content)
  }
}
