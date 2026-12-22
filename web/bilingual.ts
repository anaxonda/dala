// Translations marked the way bitextual's reader and converters expect
// (packages/core/bilingual-epub.ts), so a translated article gets the same
// layouts, menus and downloads as any other bilingual book.
import JSZip from "jszip"
import type { TranslationDisplay } from "./translate.ts"

const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, dd, dt, td, th, caption, figcaption, blockquote, div, section, article, header, footer, main, aside, figure, details, summary, address, center, ul, ol, dl, table, body"
const PARAGRAPH = /^(?:p|h[1-6])$/i

const isBlock = (node: Node) => node.nodeType === 1 && ((node as Element).matches(BLOCKS + ", hr, pre") || !!(node as Element).querySelector(BLOCKS))
const isBreak = (node: Node | null) => node?.nodeName.toLowerCase() === "br"

/**
 * The passages to translate as wholes: a paragraph, list item or cell, or,
 * where text sits loose beside other blocks (or between double line breaks),
 * each run of it, wrapped in a span.
 */
export function passages(doc: Document, texts: Text[]): Element[] {
  const found = new Set<Element>()
  const wrapped = new Map<Element, Map<Node, Element>>()
  for (const text of texts) {
    const block = text.parentElement!.closest(BLOCKS) ?? doc.body
    let runs = wrapped.get(block)
    if (!runs) {
      runs = new Map()
      wrapped.set(block, runs)
      const children = Array.from(block.childNodes)
      const pieces: Node[][] = [[]]
      let split = block === doc.body
      children.forEach((node, index) => {
        const double = isBreak(node) && (isBreak(nextSolid(children, index, 1)) || isBreak(nextSolid(children, index, -1)))
        if (isBlock(node) || double) {
          split = true
          pieces.push([])
        } else pieces.at(-1)!.push(node)
      })
      if (split) {
        for (const piece of pieces) {
          while (piece.length && !piece[0].textContent?.trim() && piece[0].nodeType !== 1) piece.shift()
          if (!piece.some(node => node.textContent?.trim())) continue
          const run = doc.createElement("span")
          run.className = "bitextual-passage"
          piece[0].parentNode!.insertBefore(run, piece[0])
          run.append(...piece)
          for (const node of piece) runs.set(node, run)
        }
      }
    }
    let top: Node = text
    while (top.parentNode && top.parentNode !== block && !runs.has(top)) top = top.parentNode
    found.add(runs.get(top) ?? block)
  }
  // a span nobody needed (its text isn't translated) goes away again
  for (const runs of wrapped.values()) {
    for (const run of new Set(runs.values())) if (!found.has(run)) run.replaceWith(...Array.from(run.childNodes))
  }
  return [...found]
}

function nextSolid(nodes: Node[], index: number, step: 1 | -1): Node | null {
  let node = nodes[index + step]
  while (node && node.nodeType !== 1 && !node.textContent?.trim()) node = nodes[(index += step) + step]
  return node ?? null
}

/** Puts a translation after its passage, or at the end inside a list item, cell or other container. */
export function placeTranslation(doc: Document, source: Element, translation: string, language: string) {
  const run = source.className === "bitextual-passage"
  const after = run || PARAGRAPH.test(source.tagName)
  const element = doc.createElement(after && !run ? "p" : "span")
  element.className = "bitextual-inline-translation bitextual-machine-translation" + (after ? "" : " bitextual-inline-in")
  element.lang = language
  const content = doc.createElement("span")
  content.className = "bitextual-inline-content"
  content.textContent = translation
  element.append(content)
  if (after) source.after(element)
  else source.append(element)
}

export const translationCss = `
  .bitextual-inline-translation{margin:.15em 0 .75em 1.1em;padding:0;text-indent:0;font-size:.9em;line-height:1.25;color:#444}
  .bitextual-inline-content{font-style:italic}
  span.bitextual-inline-translation{display:block}
  .bitextual-inline-in{margin-left:0}
  .dala-translation-pair{width:100%;table-layout:fixed;border:0}
  .dala-translation-pair td{width:50%;vertical-align:top;overflow-wrap:anywhere;border:0;padding:0 .4em}
  .dala-translation-pair .bitextual-inline-translation{margin:1em 0}`

/** A language's code: "es" from es, Spanish or español. */
export function languageCode(value: string): string {
  const text = value.trim()
  if (/^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(text)) return text
  const wanted = text.toLowerCase()
  const english = new Intl.DisplayNames(["en"], { type: "language" })
  for (let a = 97; a < 123; a++) {
    for (let b = 97; b < 123; b++) {
      const code = String.fromCharCode(a, b)
      const name = english.of(code)
      if (!name || name === code) continue
      if (name.toLowerCase() === wanted) return code
      if (new Intl.DisplayNames([code], { type: "language" }).of(code)?.toLowerCase() === wanted) return code
    }
  }
  return "und"
}

/** The chosen layout, made from the saved book (which keeps every translation under its paragraph). */
export async function inLayout(bytes: ArrayBuffer, display?: TranslationDisplay): Promise<ArrayBuffer> {
  if (display === "popup_footnote") {
    const { convert } = await import(new URL("bitextual.js", document.baseURI).href) as typeof import("./vendor/bitextual.js")
    const made = await convert(new Uint8Array(bytes), { to: "footnote", resizeImage: false })
    return made.slice().buffer as ArrayBuffer
  }
  if (display !== "side_by_side") return bytes
  const zip = await JSZip.loadAsync(bytes)
  for (const name of Object.keys(zip.files).filter(name => /\.xhtml$/.test(name))) {
    const doc = new DOMParser().parseFromString(await zip.file(name)!.async("string"), "application/xhtml+xml")
    const translations = doc.querySelectorAll("p.bitextual-inline-translation")
    if (!translations.length || doc.querySelector("parsererror")) continue
    for (const translation of translations) {
      const source = translation.previousElementSibling
      if (!source || !PARAGRAPH.test(source.tagName)) continue
      const make = (tag: string) => doc.createElementNS("http://www.w3.org/1999/xhtml", tag)
      const [table, body, row, left, right] = ["table", "tbody", "tr", "td", "td"].map(make)
      table.setAttribute("class", "dala-translation-pair")
      source.before(table)
      table.append(body)
      body.append(row)
      row.append(left, right)
      left.append(source)
      right.append(translation)
    }
    zip.file(name, new XMLSerializer().serializeToString(doc))
  }
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" })
  return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" })
}
