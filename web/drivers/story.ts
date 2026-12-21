import { hostMatches, meta, plainText } from "./shared.ts"

interface StoryBody {
  html: string
  summary?: Element | null
}

function figureWithCaption(image: Element, caption: Element | null): Element {
  const figure = image.ownerDocument.createElement("figure")
  figure.append(image.cloneNode(true))
  if (caption && plainText(caption)) {
    figure.appendChild(image.ownerDocument.createElement("figcaption")).append(...caption.cloneNode(true).childNodes)
  }
  return figure
}

export function newYorkerHasGate(doc: Document): boolean {
  return Array.from(doc.querySelectorAll('article [data-testid="PaywallInlineBarrierWrapper"]'))
    .some(gate => plainText(gate) || gate.querySelector("iframe, form"))
}

function newYorkerFigure(figure: Element): Element {
  const image = figure.querySelector("img[src]")
  if (!image || figure.querySelector("figcaption")) return figure
  const caption = figure.ownerDocument.createElement("span")
  for (const detail of figure.querySelectorAll(".caption__text, .caption__credit")) {
    if (caption.childNodes.length) caption.append(" ")
    caption.append(...detail.cloneNode(true).childNodes)
  }
  return figureWithCaption(image, caption)
}

function newYorkerStory(story: Element, gated: boolean): StoryBody | undefined {
  const chunks = story.querySelector('[data-testid="ArticlePageChunks"]')
  if (!chunks) return
  for (const node of chunks.querySelectorAll("[hidden], [inert], [aria-hidden='true'], [style]")) {
    const style = (node as HTMLElement).style
    if (node.matches("[hidden], [inert], [aria-hidden='true']") ||
        style?.display === "none" || style?.visibility === "hidden") node.remove()
  }
  const sections = Array.from(chunks.querySelectorAll('[data-testid="BodyWrapper"]'))
    .filter(section => !section.parentElement?.closest('[data-testid="BodyWrapper"]'))
  const title = story.querySelector("header h1")
  const lead = story.querySelector("header .lead-asset figure")
  const header = [title?.outerHTML, lead && newYorkerFigure(lead).outerHTML]
  if (gated) {
    const preview = chunks.querySelector('[data-testid="BodyWrapper"] > p, [data-testid="BodyWrapper"] .body__inner-container > p')
    return { html: [...header, preview && !preview.closest(".paywall") ? preview.outerHTML : ""].join("\n") }
  }
  if (sections.length < 2 || !sections.some(section => section.querySelector("p"))) return

  for (const section of sections) {
    for (const figure of section.querySelectorAll("figure.asset-embed")) {
      const editorial = newYorkerFigure(figure)
      if (editorial !== figure) figure.replaceWith(editorial)
    }
  }
  return { html: [...header, ...sections.map(node => node.outerHTML)].join("\n") }
}

function guardianStory(story: Element): StoryBody | undefined {
  const body = story.querySelector("[data-gu-name='body'] .article-body-viewer-selector")
  if (!body?.querySelector("p")) return

  // The inline card is populated by the publisher after load. Keep the
  // actual captured card and its image through HTML sanitization.
  for (const card of body.querySelectorAll('figure[data-spacefinder-role="richLink"] gu-island[name="RichLinkComponent"]')) {
    if (card.querySelector("img[src]")) card.replaceWith(...card.childNodes)
    else card.closest("figure")?.remove()
  }
  const lead = story.querySelector("[data-gu-name='media'] figure:has(img[src])")
  const seen = new Set<string>()
  for (const caption of lead?.querySelectorAll("figcaption") ?? []) {
    const text = plainText(caption)
    if (seen.has(text)) caption.remove()
    else seen.add(text)
  }
  return {
    html: [lead?.outerHTML, body.innerHTML].filter(Boolean).join("\n"),
    summary: story.querySelector("[data-gu-name='standfirst']"),
  }
}

function columnStory(story: Element): StoryBody | undefined {
  const parts = Array.from(story.querySelectorAll(".post-content"))
    .filter(part => !part.parentElement?.closest(".post-content") && part.closest("article") === story)
  if (parts.length < 2 || !parts.every(part => part.querySelector("p"))) return

  const lead = Array.from(story.querySelectorAll(":scope > header p, :scope > header img.intro-image"))
    .filter(node => !node.closest(".byline, .author, .post-meta") && !node.parentElement?.closest("p"))
    .map(node => {
      if (!node.matches("img")) return node.outerHTML
      const caption = node.closest(".ars-lightbox-item")?.querySelector(".pswp-caption-content .caption-content") ?? null
      return caption ? figureWithCaption(node, caption).outerHTML : node.outerHTML
    })
  const stamp = story.querySelector(":scope > header time[data-mode='dateTime']")
  if (stamp) {
    const line = story.ownerDocument.createElement("p")
    line.textContent = plainText(stamp)
    lead.unshift(line.outerHTML)
  }
  const kicker = story.querySelector(":scope > header .upper-deck__text")
  if (kicker) lead.unshift(`<p>${kicker.innerHTML}</p>`)
  const credits = Array.from(story.querySelectorAll(".listing-credit"))
    .filter(node => node.closest("article") === story && !node.closest(".post-content"))
  return { html: [...lead, ...parts.map(part => part.innerHTML), ...credits.map(node => node.outerHTML)].join("\n") }
}

export function storyBody(doc: Document, url: string, newYorkerGated: boolean): StoryBody | undefined {
  const host = new URL(url).hostname
  const story = doc.querySelector("article")
  if (!story) return
  if (hostMatches(host, "newyorker.com")) return newYorkerStory(story, newYorkerGated)
  if (hostMatches(host, "theguardian.com")) return guardianStory(story)
  return columnStory(story)
}

export function storySummary(doc: Document, url: string): Element | null | undefined {
  const host = new URL(url).hostname
  if (host === "blog.cloudflare.com") {
    // Alternate editions are part of the lead, alongside the byline.
    return Array.from(doc.querySelectorAll("article header > p")).find(paragraph =>
      paragraph.querySelector("a[href]") && /^This post is also available in\b/i.test(plainText(paragraph)))
  }
  if (!hostMatches(host, "aeon.co")) return
  const description = meta(doc, "description") || meta(doc, "og:description")
  const headline = doc.querySelector("main h1")
  const subtitle = headline?.nextElementSibling
  if (description && subtitle?.matches("h2") && plainText(subtitle) === description) return subtitle
}
