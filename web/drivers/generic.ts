import { Readability } from "@mozilla/readability"
import createDOMPurify from "dompurify"
import { articleTitle, meta, parseHtml, plainText, webUrl } from "./shared.ts"
import type { Extracted } from "./shared.ts"

const widgets = [
  "[aria-label*='share' i]", "[data-testid*='share' i]", "[data-cy*='share' i]",
  "[data-cy*='player' i]", "[data-testid*='player' i]", "[data-testid*='video' i]",
  ".jwplayer", "[class*='social' i]", "[class*='share' i]", "[class*='related' i]",
  "[class*='trending' i]", "[class*='recommended' i]", "[class*='video-player' i]",
  "[class*='advertisement' i]", "[class^='ad-' i]", "[class*=' ad-' i]",
].join(",")
const boilerplate = /^(?:social sharing|popular now(?:\s+in .*)?|trending videos?|discover more from .+|recommended(?: for you)?|related stories?|related articles?|related podcast|table of contents|download pdf|advertisement|listen to this article|watch\s*\|.*)$/i

export function resolveMediaAndLinks(root: ParentNode, url: string): void {
  for (const link of root.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href")!.trim()
    if (/^(?:#|mailto:|tel:)/i.test(href)) continue
    const absolute = webUrl(href, url)
    if (absolute) link.setAttribute("href", absolute.href)
    else link.removeAttribute("href")
  }
  for (const image of root.querySelectorAll("img")) {
    const current = image.getAttribute("src")
    const lazy = ["data-src", "data-original", "data-lazy-src", "data-url"]
      .map(name => image.getAttribute(name)).find(value => value?.trim())
    const src = lazy && (!current || /^(?:data:|.*(?:placeholder|spacer|blank)[._-])/i.test(current)) ? lazy : current
    if (!src) continue
    const absolute = webUrl(src, url)
    if (absolute) image.setAttribute("src", absolute.href)
    else if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(src)) image.setAttribute("src", src)
    else image.removeAttribute("src")
  }
}

export function sanitizeArticle(html: string, url: string): string {
  const doc = parseHtml(html)
  resolveMediaAndLinks(doc, url)
  return createDOMPurify(window).sanitize(doc.body.innerHTML, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "base", "button", "form", "iframe", "input", "link", "meta", "noscript", "object", "script",
      "style", "template",
    ],
    FORBID_ATTR: ["srcdoc", "style", "ping"],
  })
}

function cleanPage(doc: Document): void {
  for (const node of doc.querySelectorAll(widgets)) {
    if (!node.matches("main, article, [role='main'], body, html") && plainText(node).length <= 2400) node.remove()
  }
  for (const node of doc.querySelectorAll("h1, h2, h3, h4, h5, p, button")) {
    if (!boilerplate.test(plainText(node))) continue
    const container = node.parentElement
    if (container?.matches("aside, section, div") && container.children.length < 6 &&
        plainText(container).length <= 2400 && !container.querySelector("article, main")) container.remove()
    else node.remove()
  }
  for (const figure of doc.querySelectorAll("figure")) {
    const credits = Array.from(figure.querySelectorAll(".Figure-credit, [class*='image-credit' i], [class*='photo-credit' i]"))
      .filter(node => !node.closest("figcaption"))
    const credit = [...new Set(credits.map(plainText).filter(Boolean))]
    if (!credit.length) continue
    for (const node of credits) node.remove()
    const caption = figure.querySelector("figcaption") ?? figure.appendChild(doc.createElement("figcaption"))
    for (const text of credit) {
      if (!plainText(caption).includes(text)) caption.append(caption.textContent ? ` ${text}` : text)
    }
  }
  for (const button of doc.querySelectorAll("button")) {
    if (button.querySelector("img, picture, figure")) button.replaceWith(...button.childNodes)
  }
  for (const node of doc.querySelectorAll("script, style, noscript, iframe, footer, nav, aside, form, button, svg")) {
    node.remove()
  }
}

export function extractGeneric(document: Document, url: string): Extracted {
  const doc = document.cloneNode(true) as Document
  const sourceTitle = articleTitle(doc)
  const author = meta(doc, "author") || meta(doc, "article:author")
  cleanPage(doc)
  resolveMediaAndLinks(doc, url)
  // Readability uses document.baseURI to resolve links. Ignore captured base tags.
  for (const element of doc.querySelectorAll("base")) element.remove()
  const base = doc.createElement("base")
  base.href = url
  doc.head.prepend(base)

  const fallback = doc.querySelector("article, main, [role='main']") ?? doc.body
  const fallbackHtml = fallback.innerHTML
  const result = new Readability(doc, { keepClasses: true }).parse()
  return {
    title: result?.title || sourceTitle || url,
    author: result?.byline || author,
    html: sanitizeArticle(result?.content || fallbackHtml, url),
  }
}
