import { plainText } from "./shared.ts"

function nasaAsset(document: Document): Element | undefined {
  const body = document.querySelector("article.type-stma .entry-content")
  if (!body?.querySelector(".stma-custom-fields-wrapper")) return
  const article = body.cloneNode(true) as Element
  for (const node of article.querySelectorAll(
    ".wp-block-nasa-blocks-secondary-navigation, nav, .controls-container, .open-close-btn-container",
  )) node.remove()
  for (const icons of article.querySelectorAll(".wp-block-nasa-blocks-credits-and-details .social-icons")) {
    const column = icons.parentElement?.parentElement
    if (plainText(column?.querySelector("h2")) === "Share") column?.remove()
    else icons.remove()
  }
  // The publisher separates these adjacent spans with CSS that EPUBs don't carry.
  for (const definition of article.querySelectorAll(".stma-tooltip-title + .stma-tooltip-body")) {
    definition.before(" ")
  }
  // EPUB readers should show the extended description at its original position.
  for (const disclosure of article.querySelectorAll("details.stma-extended-description")) {
    const section = document.createElement("section")
    if (disclosure.id) section.id = disclosure.id
    const summary = disclosure.querySelector("summary")
    if (summary) {
      const heading = document.createElement("h2")
      heading.textContent = plainText(summary)
      summary.replaceWith(heading)
    }
    section.append(...disclosure.childNodes)
    disclosure.replaceWith(section)
  }
  const introTitle = article.querySelector(".wp-block-nasa-blocks-article-intro h1")
  introTitle?.remove()
  return article
}

function wordpressBlog(document: Document): Element | undefined {
  const story = document.querySelector("#wpblog-post-body")?.closest("article")
  if (!story) return
  const article = story.cloneNode(true) as Element
  for (const node of article.querySelectorAll(".wpblog-post-hero__related-reading")) node.remove()
  return article
}

export function publisherBody(document: Document, url: string): string | undefined {
  const source = new URL(url)
  if (source.hostname === "science.nasa.gov" && source.pathname.startsWith("/asset/")) {
    return nasaAsset(document)?.innerHTML
  }
  if (source.hostname === "wordpress.com" && source.pathname.startsWith("/blog/")) {
    return wordpressBlog(document)?.innerHTML
  }
}
