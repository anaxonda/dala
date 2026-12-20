import type { Capture, Fetcher } from "../types.ts"
import { resolveMediaAndLinks } from "./generic.ts"
import { articleTitle, escapeHtml, parseHtml, plainText, readResponse, webUrl } from "./shared.ts"
import type { Extracted } from "./shared.ts"

const postSelector = "article.message, article.message--post, li.message, .crawler-post, .topic-post"

export function isForum(document: Document): boolean {
  return !!document.querySelector('[data-template="thread_view"], article.message--post, li.message .messageContent, .crawler-post .post[itemprop="text"], .topic-post .cooked')
}

function pageNumber(url: URL): number | undefined {
  const route = url.search.startsWith("?threads/") ? url.search.split("&", 1)[0] : url.pathname
  const page = url.searchParams.get("page") ?? route.match(/\/page[-/](\d+)\/?$/)?.[1]
  return page && /^\d+$/.test(page) ? Number(page) : undefined
}

function nextPage(doc: Document, source: URL, number: number): URL | undefined {
  const selectors = "link[rel~='next'][href], a[rel~='next'][href], a.pageNav-jump--next[href], a.pageNavSimple-el--next[href]"
  const candidates = Array.from(doc.querySelectorAll(selectors))
  const labels = new Set(["next", "next >", "next>", String(number + 1)])
  candidates.push(...Array.from(doc.querySelectorAll("a[href]")).filter(node => labels.has(plainText(node).toLowerCase())))
  for (const node of candidates) {
    const href = webUrl(node.getAttribute("href"), source.href)
    if (!href || href.origin !== source.origin) continue
    href.hash = ""
    if ((pageNumber(href) ?? number + 1) === number + 1 && href.href !== source.href) return href
  }
}

interface Post {
  id: string
  author: string
  date: string
  body: Element
}

export interface ForumOptions {
  includesPage?: (page: number) => boolean
  lastPage?: number
}

export async function extractForum(
  capture: Capture, document: Document, fetcher?: Fetcher, options: ForumOptions = {},
): Promise<Extracted | undefined> {
  const title = articleTitle(document) || capture.url
  let doc = document
  let url = new URL(capture.url)
  url.hash = ""
  let page = pageNumber(url) ?? 1
  const pages: { page: number; posts: Post[] }[] = []
  const seenUrls = new Set<string>()
  const anchors = new Map<string, string>()
  for (let count = 0; count < 100 && page <= (options.lastPage ?? Infinity); count++) {
    if (seenUrls.has(url.href)) break
    seenUrls.add(url.href)
    const posts: Post[] = []
    const selected = options.includesPage?.(page) ?? true
    for (const post of selected ? doc.querySelectorAll(postSelector) : []) {
      const body = post.querySelector('.message-body, .message-content, .messageContent, .bbWrapper, .post[itemprop="text"], .cooked')
      if (!body) continue
      const safeBody = body.cloneNode(true) as Element
      for (const controls of safeBody.querySelectorAll("button, .message-actionBar, .actionBar, .bbCodeBlock-expandLink")) {
        controls.remove()
      }
      resolveMediaAndLinks(safeBody, url.href)
      const key = post.id || post.getAttribute("data-content") || `page-${page}-post-${posts.length + 1}`
      if (anchors.has(key)) continue
      const anchor = `p_${key.replace(/[^\w-]+/g, "-")}`
      anchors.set(key, anchor)
      const numeric = key.match(/^(?:post-)?(\d+)$/)?.[1]
      if (numeric) {
        anchors.set(numeric, anchor)
        anchors.set(`post-${numeric}`, anchor)
      }
      const author = plainText(post.querySelector('.username, .author, .creator [itemprop="name"], .names .first')) ||
        post.getAttribute("data-author") || "Anonymous"
      const time = post.querySelector("time")
      posts.push({ id: anchor, author: author.replace(/,$/, ""), date: time?.getAttribute("datetime") || plainText(time), body: safeBody })
    }
    if (posts.length) pages.push({ page, posts })
    if (page === options.lastPage) break
    const next = nextPage(doc, url, page)
    if (!next || seenUrls.has(next.href)) break
    const html = await readResponse(capture, next.href, fetcher)
    if (!html) break
    doc = parseHtml(html)
    url = next
    page = pageNumber(next) ?? page + 1
  }
  if (!pages.length) return
  const html = pages.map(({ page, posts }) => {
    const heading = pages.length > 1 ? `<h2 id="page_${page}">Page ${page}</h2>` : ""
    return heading + posts.map(({ id, author, date, body }) => {
      for (const link of body.querySelectorAll("a.bbCodeBlock-sourceJump, a.AttributionLink")) {
        const href = link.getAttribute("href") ?? ""
        const target = link.getAttribute("data-content-selector")?.replace(/^#/, "") ||
          href.match(/(?:id=|post-)(\d+)/)?.[1] || ""
        const anchor = anchors.get(target)
        if (anchor) link.setAttribute("href", `#${anchor}`)
      }
      return `<section class="forum-post" id="${id}"><p><strong>${escapeHtml(author)}</strong>${date ? ` <time>${escapeHtml(date)}</time>` : ""}</p>${body.innerHTML}</section>`
    }).join("")
  }).join("")
  return { title, author: "Forum", tocTitle: "Thread", pageNavigation: true, html }
}
