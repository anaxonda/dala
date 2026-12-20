import { hostMatches } from "./shared.ts"

const pageControls = [
  "#siteNotice", "#frb-main", ".frb-dialog", ".centralNotice",
  "#toc", ".toc", ".mw-editsection", ".mw-editsection-like", ".mw-editintro",
  ".navbar", ".mw-collapsible-toggle", ".mw-ui-icon-element",
].join(",")

export function wikipediaBody(doc: Document, url: string): string | undefined {
  if (!hostMatches(new URL(url).hostname, "wikipedia.org")) return

  // The regular site wraps the parser output, while the REST HTML places
  // it directly in the body. Both already separate the article from the skin.
  const article = doc.querySelector("#mw-content-text .mw-parser-output") ??
    (doc.body.matches(".mw-parser-output.parsoid-body") ? doc.body : null)
  if (!article?.querySelector("p, li, table, figure, h2")) return

  const content = article.cloneNode(true) as Element
  for (const node of content.querySelectorAll(pageControls)) node.remove()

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
