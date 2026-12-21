import JSZip from "jszip"
import { escapeHtml } from "./drivers/shared.ts"
import { imageForPrint } from "./media.ts"
import { sanitizeFragment, serializeWorkerHtml } from "./worker-sanitize.ts"

export type PdfPageSize = "letter" | "a4" | "ereader"

const pageStyles: Record<PdfPageSize, { size: string; margin: string; imageHeight: string }> = {
  letter: { size: "letter", margin: "0.7in 0.65in", imageHeight: "8.5in" },
  a4: { size: "A4", margin: "18mm 16mm", imageHeight: "225mm" },
  ereader: { size: "90mm 120mm", margin: "5mm", imageHeight: "104mm" },
}

export function printCss(size: PdfPageSize = "letter"): string {
  return bookPrintCss(size, "Dala")
}

function bookPrintCss(size: PdfPageSize, title: string): string {
  const paper = pageStyles[size] ?? pageStyles.letter
  const header = runningHeader(size, title)
  const marginFont = `font: ${size === "ereader" ? "7pt" : "9pt"} Georgia, serif; color: #444;`
  return `
    @page { size:${paper.size}; margin:${paper.margin};
      @top-center { content: "${header}"; ${marginFont} }
      @bottom-center { content: counter(page) " / " counter(pages); ${marginFont} }
    }
    body { margin: 0; font: ${size === "ereader" ? "10pt/1.32" : "11pt/1.5"} Georgia, serif; color: #111; }
    h1,h2,h3,h4,h5,h6 { break-after: avoid; break-inside: avoid; overflow-wrap: anywhere; }
    p, li, blockquote, pre { orphans: 2; widows: 2; overflow-wrap: anywhere; }
    a { overflow-wrap: anywhere; }
    pre { white-space: pre-wrap; }
    img { max-width: 100%; max-height: ${paper.imageHeight}; width: auto; height: auto; }
    figure { margin: 1em 0; break-inside: avoid; }
    blockquote { margin-inline: 1em; }
    table { width: 100%; table-layout: fixed; overflow-wrap: anywhere; }
    section.print-chapter { break-before: page; }
    .print-contents ol { padding-inline-start: 1.5em; }
    .print-contents li { margin-block: .45em; break-inside: avoid; }
    .hn-comments ol { list-style: none; padding-left: 1em; }
    .hn-comments > ol { padding-left: 0; }
    .hn-comments li { margin-block: .75em; }
    .hn-comments ol ol { border-left: 1px solid #aaa; }
    .nav-btn { min-width: 1.4em; display: inline-block; text-align: center; }
    .nav-btn.ghost { visibility: hidden; }
    .dala-translation-pair td { width: 50%; vertical-align: top; }
    .dala-translation { font-style: italic; }
  `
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
export async function renderPrintHtml(bytes: ArrayBuffer, size: PdfPageSize = "letter", stylesheetUrl?: string): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const opf = await zip.file("book.opf")?.async("string")
  if (!opf) throw new Error("This book is unavailable for printing.")
  const parser = new DOMParser()
  const pkg = parser.parseFromString(opf, "application/xml")
  const items = Array.from(pkg.querySelectorAll("manifest > item"))
  const manifest = new Map(items.filter(item => !item.getAttribute("properties")?.split(/\s+/).includes("nav"))
    .map(item => [item.id, item.getAttribute("href") ?? ""]))
  const imageTypes = new Map(items.filter(item =>
    /^image\/(?:jpeg|png|gif|webp|svg\+xml)$/.test(item.getAttribute("media-type") ?? ""))
    .map(item => [item.getAttribute("href")!, item.getAttribute("media-type")!]))
  const paths = Array.from(pkg.querySelectorAll("spine > itemref"), ref => manifest.get(ref.getAttribute("idref") ?? ""))
    .filter((path): path is string => Boolean(path))
  if (!paths.length) throw new Error("This book has no printable chapters.")
  const sections = new Map(paths.map((path, index) => [path, `chapter-${index + 1}`]))
  const doc = parser.parseFromString("<html><head></head><body></body></html>", "text/html")
  const title = pkg.getElementsByTagName("dc:title")[0]?.textContent?.replace(/\s+/g, " ").trim() || "Dala"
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
  const chapterRules: string[] = []
  const imageCache = new Map<string, string>()
  for (const [path, id] of sections) {
    const text = await zip.file(path)?.async("string")
    const body = text && parser.parseFromString(text, "application/xhtml+xml").querySelector("body")
    if (!body) throw new Error("A chapter is unavailable for printing.")
    const fragment = sanitizeFragment(body.innerHTML, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["base", "link", "meta", "style", "iframe", "form", "input", "button", "audio", "video", "source", "track"],
      FORBID_ATTR: ["style", "srcset", "autofocus", "ping"],
    })
    if (!fragment) throw new Error("Could not prepare a chapter for printing.")
    const chapterTitle = fragment.querySelector("h1,h2,h3")?.textContent?.replace(/\s+/g, " ").trim()
      || `Chapter ${entries.children.length + 1}`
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
        @page ${page} { @top-center { content: "${runningHeader(size, title, chapterTitle)}"; } }
      `)
    }
    for (const element of fragment.querySelectorAll("[id]")) element.id = `${id}-${element.id}`
    for (const link of fragment.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href")!
      if (/^(?:https?:\/\/|mailto:)/i.test(href)) continue
      const [file, anchor] = href.split("#", 2)
      const section = sections.get(file || path)
      if (section) link.setAttribute("href", "#" + (anchor ? `${section}-${anchor}` : section))
      else link.removeAttribute("href")
    }
    for (const image of fragment.querySelectorAll("img")) {
      const src = image.getAttribute("src") ?? ""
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
        data = `data:${printing.type};base64,${base64}`
        imageCache.set(src, data)
      }
      image.src = data
    }
    const section = doc.createElement("section")
    section.className = "print-chapter"
    section.id = id
    section.append(fragment)
    doc.body.append(section)
  }
  if (!stylesheetUrl) {
    const style = doc.createElement("style")
    style.textContent = bookPrintCss(size, title) + chapterRules.join("")
    doc.head.append(style)
  }
  const body = globalThis.window?.document ? doc.body.outerHTML : serializeWorkerHtml(doc.body)
  return `<!doctype html><html><head><meta charset="utf-8">${doc.head.innerHTML}<title>${escapeHtml(title)}</title></head>${body}</html>`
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
