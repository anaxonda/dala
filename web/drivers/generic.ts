import { Readability } from "@mozilla/readability"
import createDOMPurify from "dompurify"
import { prepareMedia } from "../media.ts"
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
  prepareMedia(root, url)
}

export function sanitizeArticle(html: string, url: string, cover?: { image: Element; identity: string }): string {
  const doc = parseHtml(html)
  resolveMediaAndLinks(doc, url)
  if (cover && !Array.from(doc.images).some(img => imageIdentity(img.getAttribute("src"), url) === cover.identity)) {
    doc.body.prepend(cover.image)
  }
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
  const gallery = "[class*='gallery' i], [class*='carousel' i], [aria-roledescription='carousel']"
  for (const group of doc.querySelectorAll(gallery)) {
    if (!group.querySelector("img") || group.matches("article, main, body, html")) continue
    // Keep offscreen slides with their captions when linearizing a gallery.
    for (const slide of [group, ...group.querySelectorAll("*")]) {
      if (!slide.matches("img") && !slide.querySelector("img")) continue
      slide.removeAttribute("aria-hidden")
      slide.removeAttribute("hidden")
      const style = (slide as HTMLElement).style
      style?.removeProperty("display")
      style?.removeProperty("visibility")
      if (!slide.matches("div, aside, ul") || slide.closest("figure")) continue
      const section = doc.createElement("section")
      section.append(...slide.childNodes)
      slide.replaceWith(section)
    }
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

function imageIdentity(src: string | null | undefined, url: string): string | undefined {
  const image = webUrl(src, url)
  if (!image) return
  const resource = webUrl(image.searchParams.get("href"), url) ?? image
  return resource.origin + resource.pathname
}

function editorialCover(doc: Document, url: string) {
  const identity = imageIdentity(meta(doc, "og:image"), url)
  if (!identity) return
  const candidates = doc.querySelectorAll("article img[src], main img[src], [role='main'] img[src]")
  const rendered = Array.from(candidates).find(img => imageIdentity(img.getAttribute("src"), url) === identity)
  if (!rendered) return
  const existingFigure = rendered.closest("figure")
  const image = existingFigure ? existingFigure.cloneNode(true) as Element : doc.createElement("figure")
  if (!existingFigure) image.append(rendered.cloneNode(true))
  return { image, identity }
}

export function extractGeneric(document: Document, url: string): Extracted {
  const doc = document.cloneNode(true) as Document
  const sourceTitle = articleTitle(doc)
  const author = meta(doc, "author") || meta(doc, "article:author")
  resolveMediaAndLinks(doc, url)
  cleanPage(doc)
  // Readability uses document.baseURI to resolve links. Ignore captured base tags.
  for (const element of doc.querySelectorAll("base")) element.remove()
  const base = doc.createElement("base")
  base.href = url
  doc.head.prepend(base)

  const fallback = doc.querySelector("article, main, [role='main']") ?? doc.body
  const cover = editorialCover(doc, url)
  // Multi-column stories can split the body into separate sibling blocks.
  // Readability sometimes selects only the final column.
  const story = doc.querySelector("article")
  const parts = Array.from(story?.querySelectorAll(".post-content") ?? [])
    .filter(part => !part.parentElement?.closest(".post-content") && part.closest("article") === story)
  if (story && parts.length > 1 && parts.every(part => part.querySelector("p"))) {
    const lead = Array.from(story.querySelectorAll(":scope > header p, :scope > header img.intro-image"))
      .filter(node => !node.closest(".byline, .author, .post-meta") && !node.parentElement?.closest("p"))
      .map(node => node.outerHTML)
    return {
      title: sourceTitle || url, author,
      html: sanitizeArticle([...lead, ...parts.map(part => part.innerHTML)].join("\n"), url, cover),
    }
  }
  const fallbackHtml = fallback.innerHTML
  const galleryFigures = Array.from(fallback.querySelectorAll("figure"))
    .filter(figure => figure.querySelector("img") && figure.querySelector("figcaption")).length
  const result = new Readability(doc, { keepClasses: true }).parse()
  const content = result?.content
  const retainedCaptions = content?.match(/<figcaption\b/gi)?.length ?? 0
  // Readability can select the short introduction and drop the body of a photo essay.
  const useGallery = fallback !== doc.body && galleryFigures >= 3 && retainedCaptions < galleryFigures / 2
  return {
    title: result?.title || sourceTitle || url,
    author: result?.byline || author,
    html: sanitizeArticle(useGallery ? fallbackHtml : content || fallbackHtml, url, cover),
  }
}
