import { articleTitle, meta, parseHtml, parseJson, plainText } from "./drivers/shared.ts"
import type { Capture } from "./types.ts"

interface Story {
  title?: string
  children?: Story[]
  descendants?: number
}

// Count nested replies without recursing through arbitrarily deep discussions.
function replies(children: Story[]): number {
  const pending = children.slice()
  let count = 0
  while (pending.length) {
    const item = pending.pop()
    if (!item || typeof item !== "object") continue
    count++
    if (Array.isArray(item.children)) for (const child of item.children) pending.push(child)
  }
  return count
}

export function withSummary(page: Capture): Capture {
  const url = new URL(page.url)
  const id = url.hostname === "news.ycombinator.com" && url.pathname === "/item" && url.searchParams.get("id")
  let title: string | undefined
  let comments: number | undefined
  if (id && /^\d+$/.test(id)) {
    const story = parseJson<Story>(page.responses?.[`https://hn.algolia.com/api/v1/items/${id}`])
      ?? parseJson<Story>(page.responses?.[`https://hacker-news.firebaseio.com/v0/item/${id}.json`])
    if (typeof story?.title === "string") title = story.title.trim()
    if (Array.isArray(story?.children)) comments = replies(story.children)
    else if (typeof story?.descendants === "number" && Number.isSafeInteger(story.descendants) && story.descendants >= 0) {
      comments = story.descendants
    }
  }
  if (page.html && (!title || comments === undefined)) {
    const doc = parseHtml(page.html)
    title ||= (id && plainText(doc.querySelector(".titleline > a"))) || articleTitle(doc)
    if (comments === undefined) {
      const link = id && Array.from(doc.querySelectorAll(".subtext a")).map(plainText)
        .find(text => /^[\d,]+ comments?$/i.test(text))
      const count = link ? link.split(" ")[0].replaceAll(",", "")
        : meta(doc, "comment_count") ?? doc.querySelector('[itemprop="commentCount"]')?.getAttribute("content")
      if (count && /^\d+$/.test(count) && Number.isSafeInteger(Number(count))) comments = Number(count)
      else {
        const rows = doc.querySelectorAll(id ? ".comment-tree .comtr" : "li.comment[id], shreddit-comment")
        if (rows.length) comments = rows.length
      }
    }
  }
  return {...page, title:title?.replace(/\s+/g, " ").trim() || page.url,
    ...(comments === undefined ? {} : {comments})}
}
