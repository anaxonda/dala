import { takeContributors, restoreContributors } from "./contributor.ts"
import { wikipediaBody } from "./wikipedia.ts"
import { Readability } from "@mozilla/readability"
import { prepareMedia } from "../media.ts"
import { sanitizeHtml } from "../worker-sanitize.ts"
import { escapeHtml, articleTitle, meta, parseHtml, plainText, webUrl } from "./shared.ts"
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

export function sanitizeArticle(
  html: string, url: string, cover?: { image: Element; identity: string }, standfirst?: Element | null,
  contributors: ReturnType<typeof takeContributors> = [],
): string {
  const doc = parseHtml(html)
  resolveMediaAndLinks(doc, url)
  if (standfirst && !plainText(doc.body).includes(plainText(standfirst))) doc.body.prepend(standfirst)
  if (cover && !Array.from(doc.querySelectorAll("img")).some(img => imageIdentity(img.getAttribute("src"), url) === cover.identity)) {
    doc.body.prepend(cover.image)
  }
  restoreContributors(doc, url, contributors)
  return sanitizeHtml(doc.body.innerHTML, {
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
  const socialIdentity = imageIdentity(meta(doc, "og:image"), url)
  const candidates = Array.from(doc.querySelectorAll("article img[src], main img[src], [role='main'] img[src]"))
  const story = doc.querySelector("article")
  const lead = story?.querySelector("figure img[src]")
  const leadFigure = lead?.closest("figure")
  // A publisher may use a different crop or an unrelated image for social
  // sharing. On the page, an explicit lead asset or eager captioned figure
  // identifies the article image even when its URL differs.
  const editorialLead = lead?.getAttribute("alt")?.trim() && (
    leadFigure?.closest("header .lead-asset, .lead-article-image") ||
    (lead.getAttribute("loading") === "eager" && leadFigure?.querySelector("figcaption"))
  )
  const rendered = editorialLead ? lead : candidates.find(img =>
    socialIdentity && imageIdentity(img.getAttribute("src"), url) === socialIdentity
  )
  // Python seeds a missing lead from publisher metadata. Require two matching
  // declarations and keep an actual lead photo ahead of any sharing artwork.
  if (!rendered && !lead?.closest("figure")?.querySelector("figcaption") && socialIdentity &&
      imageIdentity(meta(doc, "twitter:image") || meta(doc, "twitter:image:src"), url) === socialIdentity &&
      !/(?:logo|avatar|favicon|default[-_]?image)/i.test(socialIdentity)) {
    const src = webUrl(meta(doc, "og:image"), url)
    if (src) {
      const image = doc.createElement("img")
      image.setAttribute("src", src.href)
      image.setAttribute("alt", meta(doc, "og:image:alt") || "")
      return { image, identity: socialIdentity }
    }
  }
  const identity = imageIdentity(rendered?.getAttribute("src"), url)
  if (!rendered || !identity) return
  const existingFigure = rendered.closest("figure")
  const image = existingFigure ? existingFigure.cloneNode(true) as Element : doc.createElement("figure")
  if (!existingFigure) image.append(rendered.cloneNode(true))
  return { image, identity }
}

export function extractGeneric(document: Document, url: string): Extracted {
  const wiki = wikipediaBody(document, url)
  if (wiki) return { title: articleTitle(document) || url, html: sanitizeArticle(wiki, url) }
  const doc = document.cloneNode(true) as Document
  // A rendered Wikimedia fundraising dialog can be longer than the entire
  // article. Exclude it before both readability scoring and media discovery.
  if (/(^|\.)wikipedia\.org$/.test(new URL(url).hostname)) {
    for (const notice of doc.querySelectorAll("#siteNotice, #frb-main, .frb-dialog")) notice.remove()
  }
  const sourceTitle = articleTitle(doc)
  const bylineLinks = Array.from(doc.querySelectorAll("article a[rel~='author']")).map(plainText).filter(Boolean)
  const author = [...new Set(bylineLinks)].join(", ") || meta(doc, "author") || meta(doc, "article:author")
  resolveMediaAndLinks(doc, url)
  const contributors = takeContributors(doc, url)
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
  const standfirst = story?.querySelector("[data-gu-name='standfirst']")
  const parts = Array.from(story?.querySelectorAll(".post-content") ?? [])
    .filter(part => !part.parentElement?.closest(".post-content") && part.closest("article") === story)
  if (story && parts.length > 1 && parts.every(part => part.querySelector("p"))) {
    const lead = Array.from(story.querySelectorAll(":scope > header p, :scope > header img.intro-image"))
      .filter(node => !node.closest(".byline, .author, .post-meta") && !node.parentElement?.closest("p"))
      .map(node => node.outerHTML)
    const kicker = story.querySelector(":scope > header .upper-deck__text")
    if (kicker) lead.unshift(`<p>${kicker.innerHTML}</p>`)
    return {
      title: sourceTitle || url, author,
      html: sanitizeArticle([...lead, ...parts.map(part => part.innerHTML)].join("\n"), url, cover, standfirst, contributors),
    }
  }
  // Some headers place the date and byline on either side of the title.
  // Preserve these facts together without copying the share/navigation menus.
  const header = story?.querySelector("header:has(time):has(h1)")
  const date = plainText(header?.querySelector("time"))
  const writer = plainText(header?.querySelector("a[href*='/author/'] bdi"))
  const duration = Array.from(header?.querySelectorAll("span") ?? []).map(plainText)
    .find(value => /^\d+ min(?:ute)?s? read$/i.test(value))
  const publication = date && writer ? [date,writer,duration].filter(Boolean).join(" · ") : ""
  const fallbackHtml = fallback.innerHTML
  const galleryFigures = Array.from(fallback.querySelectorAll("figure"))
    .filter(figure => figure.querySelector("img") && figure.querySelector("figcaption")).length
  const result = new Readability(doc, { keepClasses: true }).parse()
  const content = result?.content
  const retainedCaptions = content?.match(/<figcaption\b/gi)?.length ?? 0
  // Readability can select the short introduction and drop the body of a photo essay.
  const useGallery = fallback !== doc.body && galleryFigures >= 3 && retainedCaptions < galleryFigures / 2
  const body = useGallery ? fallbackHtml : content || fallbackHtml
  const credit = publication && !body.includes(escapeHtml(writer)) ? `<p><em>${escapeHtml(publication)}</em></p>` : ""
  return {
    title: result?.title || sourceTitle || url,
    author: bylineLinks.length ? author : result?.byline || author,
    html: sanitizeArticle(credit + body, url, cover, standfirst, contributors),
  }
}
