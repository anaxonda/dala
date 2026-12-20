import type { Capture, Fetcher } from "../types.ts"
import {
  articleTitle, escapeHtml, parseHtml, plainText, readJson, readResponse, webUrl,
} from "./shared.ts"
import type { Extracted, LinkedArticle } from "./shared.ts"

interface Item {
  id?: number
  title?: string
  url?: string
  by?: string
  author?: string
  time?: number
  created_at_i?: number
  text?: string
  kids?: number[]
  children?: Item[]
  deleted?: boolean
  dead?: boolean
}

interface HnComment {
  id: string
  author: string
  html: string
  time?: number
  replies: HnComment[]
}

const algoliaHost = "hn.algolia.com"
const firebaseHost = "hacker-news.firebaseio.com"
const firebase = (id: string | number): string => `https://${firebaseHost}/v0/item/${id}.json`

function linkedStoryUrl(url: string | undefined | null, base: string): URL | undefined {
  const target = webUrl(url, base)
  if (target?.hostname !== "news.ycombinator.com") return target
}

export async function extractHn(
  capture: Capture, document: Document | undefined, linked: LinkedArticle, fetcher?: Fetcher,
  noComments = false,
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
    const storyLink = document?.querySelector(".titleline > a")
    const title = plainText(storyLink) || articleTitle(document)
    const body = document?.querySelector(".toptext")?.outerHTML ?? ""
    const rows = noComments ? [] : Array.from(document?.querySelectorAll(".comment-tree .comtr") ?? [])
    let current = document
    let url = new URL(capture.url)
    const seen = new Set([url.href])
    while (!noComments && current && seen.size <= 10) {
      const next = webUrl(current.querySelector(".morelink[href]")?.getAttribute("href"), url.href)
      if (!next || next.origin !== url.origin || seen.has(next.href)) break
      seen.add(next.href)
      const html = await readResponse(capture, next.href, fetcher)
      if (!html) break
      current = parseHtml(html)
      url = next
      rows.push(...current.querySelectorAll(".comment-tree .comtr"))
    }
    if (title && (body || rows.length || storyLink)) {
      const external = linkedStoryUrl(storyLink?.getAttribute("href"), capture.url)
      const article = external ? await linked(external.href) : undefined
      const discussion = renderDiscussion(capturedComments(rows))
      return {
        title,
        author: plainText(document?.querySelector(".subtext .hnuser, .subtext a[href^='user?id=']")) || "Hacker News",
        tocTitle: "Article",
        discussionLayout: "nested",
        discussionHeading: "Comments",
        html: (external ? article?.html || missingArticleHtml(external.href) : body) + discussion,
        linkedArticle: external && { url: external.href, title: article?.title, author: article?.author },
        missingLinkedArticle: article ? undefined : external?.href,
      }
    }
    return
  }

  const seen = new Set<number>()
  let generated = 0
  async function comments(item: Item, depth: number, knownId?: number): Promise<HnComment[]> {
    const replies: HnComment[] = []
    if (depth < 39) {
      for (const child of Array.isArray(item.children) ? item.children : []) {
        if (!child || typeof child !== "object") continue
        if (Number.isSafeInteger(child.id)) {
          if (seen.has(child.id!)) continue
          seen.add(child.id!)
        }
        replies.push(...await comments(child, depth + 1))
      }
      for (const childId of Array.isArray(item.kids) ? item.kids : []) {
        if (!Number.isSafeInteger(childId) || seen.has(childId)) continue
        seen.add(childId)
        const child = await readJson<Item>(capture, firebase(childId), fetcher)
        if (child) replies.push(...await comments(child, depth + 1, childId))
      }
    }
    if (!item.text || item.deleted || item.dead || depth < 0) return replies
    return [{
      id: knownId !== undefined || Number.isSafeInteger(item.id) ? `c_${knownId ?? item.id}` : `c_local_${++generated}`,
      author: item.author || item.by || "Anonymous",
      html: item.text,
      time: item.time ?? item.created_at_i,
      replies,
    }]
  }

  const external = webUrl(story.url, capture.url)
  const target = external && external.hostname !== "news.ycombinator.com" ? external.href : undefined
  const article = target ? await linked(target) : undefined
  const html = target ? article?.html || missingArticleHtml(target) : story.text || ""
  const discussion = noComments ? [] : await comments(story, -1)
  discussion.sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
  return {
    title: story.title,
    author: story.author || story.by || "Hacker News",
    tocTitle: "Article",
    discussionLayout: "nested",
    discussionHeading: "Comments",
    html: html + renderDiscussion(discussion),
    linkedArticle: target ? { url: target, title: article?.title, author: article?.author } : undefined,
    missingLinkedArticle: article ? undefined : target,
  }
}

function missingArticleHtml(url: string): string {
  return `<div class="missing-article"><p>Dala couldn’t save the linked article.</p>
    <p><a href="${escapeHtml(url)}">Open the linked article</a> and use Add to Dala to include it separately, or download this thread with the Dala extension.</p></div>`
}

function capturedComments(rows: Element[]): HnComment[] {
  const roots: HnComment[] = []
  const seen = new Set<string>()
  const parents: { indent: number; node: HnComment }[] = []
  for (const [index, row] of rows.entries()) {
    const id = /^\d+$/.test(row.id) ? `c_${row.id}` : `c_local_${index + 1}`
    if (seen.has(id)) continue
    seen.add(id)
    const body = row.querySelector(".commtext") ?? row.querySelector("td")
    if (!body) continue
    const indent = Number(row.querySelector(".ind")?.getAttribute("indent") ??
      row.querySelector(".ind img")?.getAttribute("width") ?? 0)
    while (parents.length && parents.at(-1)!.indent >= indent) parents.pop()
    const node = { id, author: plainText(row.querySelector(".hnuser, .comhead > a[href^='user?id=']")) || "Anonymous", html: body.innerHTML, replies: [] }
    const siblings = parents.at(-1)?.node.replies ?? roots
    siblings.push(node)
    parents.push({ indent, node })
  }
  return roots
}

function renderDiscussion(roots: HnComment[]): string {
  function button(target: string | undefined, icon: string, label: string): string {
    return target ? `<a class="nav-btn" href="#${target}" title="${label}" aria-label="${label}">${icon}</a>`
      : `<span class="nav-btn ghost" aria-hidden="true">${icon}</span>`
  }
  function list(items: HnComment[], parent?: string, root?: string, nextRoot?: string, depth = 0): string {
    if (!items.length || depth >= 40) return ""
    return `<ol>${items.map((item, index) => {
      const next = items[index + 1]?.id
      const nextThread = depth ? nextRoot : next
      const nav = button(parent, "↑", "Parent") + button(depth ? next : undefined, "→", "Next Sibling") +
        button(depth > 1 ? root : undefined, "⏮", "Thread Root") + button(nextThread, "⏭", "Next Thread")
      return `<li id="${item.id}"><div class="comment">
        <div class="comment-header"><strong>${escapeHtml(item.author)}</strong><span class="nav-bar">${nav}</span></div>
        <div class="comment-body">${item.html}</div>
      </div>${list(item.replies, item.id, root ?? item.id, nextThread, depth + 1)}</li>`
    }).join("")}</ol>`
  }
  const body = list(roots)
  return body ? `<section class="comments hn-comments"><h2>HN Comments</h2>${body}</section>` : ""
}
