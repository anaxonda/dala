import { hostMatches, webUrl } from "./shared.ts"

const pageControls = [
  "#siteNotice", "#frb-main", ".frb-dialog", ".centralNotice",
  "#toc", ".toc", ".mw-editsection", ".mw-editsection-like", ".mw-editintro",
  ".navbar", ".mw-collapsible-toggle", ".mw-ui-icon-element",
].join(",")

function preserveMediaLinks(content: Element, url: string): void {
  for (const media of content.querySelectorAll("video[data-mw-tmh], audio[data-mw-tmh]")) {
    const next = media.nextElementSibling
    const nextUrl = next?.matches("a[href]") ? webUrl(next.getAttribute("href"), url) : undefined
    const file = webUrl(media.getAttribute("resource"), url) ?? nextUrl
    if (!file || !hostMatches(file.hostname, "wikipedia.org") || !/\/(?:wiki\/)?File:/i.test(file.pathname)) continue

    const playerLink = nextUrl?.href === file.href ? next : undefined
    const link = playerLink ?? media.ownerDocument.createElement("a")
    link.setAttribute("href", file.href)
    link.textContent = media.localName === "video" ? "Watch video on Wikipedia" : "Listen on Wikipedia"
    const duration = Number(media.getAttribute("data-durationhint"))
    if (Number.isSafeInteger(duration) && duration > 0) {
      link.append(` (${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")})`)
    }
    if (media.id && !link.id) link.id = media.id
    if (playerLink) media.remove()
    else media.replaceWith(link)
  }
}

export function wikipediaBody(doc: Document, url: string): string | undefined {
  if (!hostMatches(new URL(url).hostname, "wikipedia.org")) return

  // The regular site wraps the parser output, while the REST HTML places
  // it directly in the body. Both already separate the article from the skin.
  const article = doc.querySelector("#mw-content-text .mw-parser-output") ??
    (doc.body.matches(".mw-parser-output.parsoid-body") ? doc.body : null)
  if (!article?.querySelector("p, li, table, figure, h2")) return

  const content = article.cloneNode(true) as Element
  for (const node of content.querySelectorAll(pageControls)) node.remove()
  preserveMediaLinks(content, url)
  // Retain the map button with its coordinate link after the JS widget is gone.
  for (const icon of content.querySelectorAll("img.wmamapbutton")) {
    const coordinates = icon.nextElementSibling
    if (coordinates?.matches("a[href]")) coordinates.prepend(icon)
    icon.setAttribute("alt", "Map")
  }

  // Parsoid attaches the article's canonical pathname to its own fragments,
  // including citation links and backlinks. Keep them usable offline.
  for (const link of content.querySelectorAll("a.mw-selflink-fragment[href]")) {
    const href = link.getAttribute("href")!
    const fragment = href.indexOf("#")
    if (fragment > 0) link.setAttribute("href", href.slice(fragment))
  }

  // Article status indicators live beside the title in the regular skin.
  // Use their links and images without copying the surrounding page header.
  const indicators = doc.createElement("p")
  indicators.className = "mw-indicators"
  for (const image of doc.querySelectorAll("#bodyContent .mw-indicators .mw-indicator img")) {
    if (!image.getAttribute("alt")?.trim()) continue
    const link = image.closest("a[href]")
    if (link) {
      const label = link.cloneNode(false) as Element
      label.append(image.cloneNode(true))
      indicators.append(label)
    } else indicators.append(image.cloneNode(true))
  }

  return (indicators.children.length ? indicators.outerHTML : "") + content.innerHTML
}
