import type { Capture, Fetcher } from "../types.ts"
import {
  articleTitle, commentsHtml, escapeHtml, parseHtml, plainText, readJson, readResponse, webUrl,
} from "./shared.ts"
import type { Comment, Extracted, LinkedArticle } from "./shared.ts"

interface Item {
  title?: string
  url?: string
  by?: string
  author?: string
  text?: string
  kids?: number[]
  children?: Item[]
  deleted?: boolean
  dead?: boolean
}

const algoliaHost = "hn.algolia.com"
const firebaseHost = "hacker-news.firebaseio.com"
const firebase = (id: string | number): string => `https://${firebaseHost}/v0/item/${id}.json`

export async function extractHn(
  capture: Capture, document: Document | undefined, linked: LinkedArticle, fetcher?: Fetcher,
): Promise<Extracted | undefined> {
  const id = new URL(capture.url).searchParams.get("id")
  if (!id || !/^\d+$/.test(id)) return

  const algoliaPath = `/api/v1/items/${id}`
  // Prefer saved data from either API before making a live request.
  const savedAlgolia = await readJson<Item>(capture, `https://${algoliaHost}${algoliaPath}`, undefined,
    candidate => candidate.hostname === algoliaHost && candidate.pathname === algoliaPath)
  const savedFirebase = await readJson<Item>(capture, firebase(id))
  const story = savedAlgolia ?? savedFirebase ??
    await readJson<Item>(capture, `https://${algoliaHost}${algoliaPath}`, fetcher) ??
    await readJson<Item>(capture, firebase(id), fetcher)

  if (!story?.title) {
    const title = plainText(document?.querySelector(".titleline > a")) || articleTitle(document)
    const body = Array.from(document?.querySelectorAll(".toptext, .comment-tree .comtr") ?? [])
    let current = document
    let url = new URL(capture.url)
    const seen = new Set([url.href])
    while (current && seen.size <= 10) {
      const next = webUrl(current.querySelector(".morelink[href]")?.getAttribute("href"), url.href)
      if (!next || next.origin !== url.origin || seen.has(next.href)) break
      seen.add(next.href)
      const html = await readResponse(capture, next.href, fetcher)
      if (!html) break
      current = parseHtml(html)
      url = next
      body.push(...current.querySelectorAll(".comment-tree .comtr"))
    }
    if (title && body.length) return { title, html: body.map(row => row.outerHTML).join("") }
    return
  }

  const seen = new Set<number>()
  async function comment(item: Item, depth: number): Promise<Comment> {
    const replies: Comment[] = []
    if (depth < 39) {
      for (const child of Array.isArray(item.children) ? item.children : []) {
        if (child && typeof child === "object") replies.push(await comment(child, depth + 1))
      }
      for (const childId of Array.isArray(item.kids) ? item.kids : []) {
        if (!Number.isSafeInteger(childId) || seen.has(childId)) continue
        seen.add(childId)
        const child = await readJson<Item>(capture, firebase(childId), fetcher)
        if (child) replies.push(await comment(child, depth + 1))
      }
    }
    return {
      author: item.author || item.by,
      html: item.deleted || item.dead ? undefined : item.text,
      replies,
    }
  }

  const external = webUrl(story.url, capture.url)
  const article = external && external.hostname !== "news.ycombinator.com"
    ? await linked(external.href) : undefined
  const html = article?.html || story.text || (external
    ? `<p><a href="${escapeHtml(external.href)}">${escapeHtml(external.href)}</a></p>` : "")
  const discussion = await comment(story, -1)
  return {
    title: story.title,
    author: story.author || story.by,
    html: html + commentsHtml(discussion.replies ?? [], "HN Comments"),
  }
}
