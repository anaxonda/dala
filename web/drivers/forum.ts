import type { Capture, Fetcher } from "../types.ts"
import { resolveMediaAndLinks } from "./generic.ts"
import { articleTitle, escapeHtml, meta, parseHtml, plainText, readResponse, webUrl } from "./shared.ts"
import type { Extracted } from "./shared.ts"

const postSelector = "article.message, article.message--post, li.message, .crawler-post, .topic-post"
const discoursePost = ".crawler-post, .topic-post"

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
  dateTime?: string
  body: Element
}

function postDate(post: Element): Pick<Post, "date" | "dateTime"> {
  const time = post.querySelector("time")
  const displayDate = post.matches(discoursePost)
    ? post.querySelector(".post-date .relative-date, [title='Post date'] [data-time], .post-time")
    : null
  const milliseconds = Number(displayDate?.getAttribute("data-time"))
  const dateTime = time?.getAttribute("datetime") ||
    (milliseconds > 0 && milliseconds <= 8.64e15 ? new Date(milliseconds).toISOString() : undefined)
  return { date: plainText(displayDate) || dateTime || plainText(time), dateTime }
}

function discourseLead(doc: Document, url: string, posts: Post[]): string {
  const preview = webUrl(meta(doc, "og:image"), url)
  const twitter = webUrl(meta(doc, "twitter:image") || meta(doc, "twitter:image:src"), url)
  if (!preview || preview.href !== twitter?.href || /(?:logo|avatar|favicon|default[-_]?image)/i.test(preview.pathname)) return ""
  const hasPreview = posts.some(({ body }) =>
    Array.from(body.querySelectorAll("img[src]")).some(image =>
      [image.getAttribute("src"), image.getAttribute("data-dala-image-fallback"),
        image.closest("a.lightbox")?.getAttribute("href")].includes(preview.href)))
  if (hasPreview) return ""
  return `<figure class="forum-lead"><img src="${escapeHtml(preview.href)}" alt="${escapeHtml(meta(doc, "og:image:alt") || "")}"></figure>`
}

export interface ForumOptions {
  includesPage?: (page: number) => boolean
  lastPage?: number
}

export async function extractForum(
  capture: Capture, document: Document, fetcher?: Fetcher, options: ForumOptions = {},
): Promise<Extracted | undefined> {
  const title = plainText(document.querySelector("#topic-title h1, .crawler-topic-title h1")) ||
    articleTitle(document) || capture.url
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
      const numbered = post.matches(discoursePost) && post.querySelector("[id^='post_']")?.id.match(/^post_\d+$/)?.[0]
      const key = numbered || post.id || post.getAttribute("data-content") || `page-${page}-post-${posts.length + 1}`
      if (anchors.has(key)) continue
      const anchor = `p_${key.replace(/[^\w-]+/g, "-")}`
      anchors.set(key, anchor)
      const numeric = key.match(/^(?:post[-_])?(\d+)$/)?.[1]
      if (numeric) {
        anchors.set(numeric, anchor)
        anchors.set(`post-${numeric}`, anchor)
      }
      const author = plainText(post.querySelector('.username, .author, .creator [itemprop="name"], .names .first')) ||
        post.getAttribute("data-author") || "Anonymous"
      posts.push({ id: anchor, author: author.replace(/,$/, ""), ...postDate(post), body: safeBody })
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
    return heading + posts.map(({ id, author, date, dateTime, body }) => {
      for (const link of body.querySelectorAll("a.bbCodeBlock-sourceJump, a.AttributionLink")) {
        const href = link.getAttribute("href") ?? ""
        const target = link.getAttribute("data-content-selector")?.replace(/^#/, "") ||
          href.match(/(?:id=|post-)(\d+)/)?.[1] || ""
        const anchor = anchors.get(target)
        if (anchor) link.setAttribute("href", `#${anchor}`)
      }
      const time = dateTime ? ` datetime="${escapeHtml(dateTime)}"` : ""
      return `<section class="forum-post" id="${id}"><p><strong>${escapeHtml(author)}</strong>${date ? ` <time${time}>${escapeHtml(date)}</time>` : ""}</p>${body.innerHTML}</section>`
    }).join("")
  }).join("")
  const opening = pages[0].page === 1 && pages[0].posts[0].id === "p_post_1" &&
    document.querySelector(discoursePost)
  const lead = opening ? discourseLead(document, capture.url, pages.flatMap(({ posts }) => posts)) : ""
  return { title, author: "Forum", tocTitle: "Thread", pageNavigation: true, html: lead + html }
}
