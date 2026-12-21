import type { Capture, Fetcher } from "../types.ts"
import {
  commentsHtml, decodeEntities, escapeHtml, hostMatches, parseJson, plainText, readJson, webUrl,
} from "./shared.ts"
import type { Comment, Extracted, LinkedArticle } from "./shared.ts"

interface Listing<T> {
  data?: { children?: { kind?: string; data?: T }[] }
}

interface RedditComment {
  author?: string
  body_html?: string
  body?: string
  replies?: Listing<RedditComment>
}

interface RedditPost {
  author?: string
  title?: string
  selftext_html?: string
  selftext?: string
  url?: string
  video_url?: string
  preview_image?: string
  preview?: { images?: { source?: { url?: string } }[] }
  media?: { reddit_video?: { fallback_url?: string } }
  crosspost_parent_list?: RedditPost[]
}

type Thread = [Listing<RedditPost>, Listing<RedditComment>]

export const isRedditHost = (host: string): boolean =>
  hostMatches(host, "reddit.com") || host === "redd.it"

const byline = (author?: string): string | undefined =>
  author && author !== "[deleted]" ? `u/${author}` : author

function htmlBody(value: string): string {
  // Reddit responses can contain either literal markup or entity-encoded markup.
  return /^\s*</.test(value) ? value : decodeEntities(value)
}

function listingComments(listing: Listing<RedditComment> | undefined, depth = 0): Comment[] {
  const nodes = listing?.data?.children
  if (depth >= 40 || !Array.isArray(nodes)) return []
  return nodes.flatMap(node => {
    if (node?.kind !== "t1" || !node.data) return []
    const { author, body_html, body, replies } = node.data
    return [{
      author: byline(author),
      html: body_html ? htmlBody(body_html) : `<p>${escapeHtml(body || "[deleted]")}</p>`,
      replies: listingComments(replies, depth + 1),
    }]
  })
}

function capturedThread(doc: Document | undefined): { post?: RedditPost; comments: Comment[] } {
  const postNode = doc?.querySelector("shreddit-post, .sitetable > .thing.link")
  if (!postNode) return { comments: [] }
  const title = postNode.getAttribute("post-title") || plainText(postNode.querySelector("h1, a.title"))
  const body = postNode.querySelector('[slot="text-body"], .usertext-body .md')
  const preview = postNode.querySelector("img.preview[src], [slot='post-media'][src]")
  const player = postNode.querySelector("video, shreddit-player, reddit-video-player")
  const post: RedditPost = {
    title,
    author: postNode.getAttribute("author") || postNode.getAttribute("data-author") || undefined,
    selftext_html: body?.innerHTML,
    url: postNode.getAttribute("content-href") || postNode.getAttribute("data-url") ||
      postNode.querySelector("a.title[href], a[slot='title'][href]")?.getAttribute("href") ||
      preview?.getAttribute("src") || undefined,
    video_url: player?.getAttribute("src") || player?.querySelector("source[src]")?.getAttribute("src") || undefined,
    preview_image: player?.getAttribute("poster") || player?.getAttribute("preview") || undefined,
  }

  const selector = postNode.localName === "shreddit-post" ? "shreddit-comment" : ".commentarea .thing.comment"
  const roots: Comment[] = []
  const replies = new Map<Element, Comment[]>()
  const ids = new Map<string, Comment[]>()
  for (const node of doc!.querySelectorAll(selector)) {
    const parent = node.parentElement?.closest(selector)
    const parentId = node.getAttribute("parentid")
    const branch = (parent ? replies.get(parent) : parentId ? ids.get(parentId) : undefined) ?? roots
    const commentBody = node.querySelector('[slot="comment"], :scope > .entry .usertext-body .md')
    const children: Comment[] = []
    if (commentBody?.closest(selector) === node) {
      branch.push({
        author: byline(node.getAttribute("author") || node.getAttribute("data-author") || undefined),
        html: commentBody.innerHTML,
        replies: children,
      })
      replies.set(node, children)
    } else {
      replies.set(node, branch)
    }
    const id = node.getAttribute("thingid")
    if (id) ids.set(id, replies.get(node)!)
  }
  return { post, comments: roots }
}

export async function extractReddit(
  capture: Capture, document: Document | undefined, linked: LinkedArticle, fetcher?: Fetcher,
  findLinked?: (url:string) => Capture | undefined,
): Promise<Extracted | undefined> {
  const source = new URL(capture.url)
  const api = new URL(source)
  api.hash = ""
  api.pathname = api.pathname.replace(/\/$/, "").replace(/\.json$/, "")
  if (source.hostname === "redd.it" && /^\/[^/]+$/.test(api.pathname)) {
    api.hostname = "www.reddit.com"
    api.pathname = `/comments${api.pathname}`
  }
  api.pathname = api.pathname.replace(/^\/gallery\//, "/comments/")
  const id = api.pathname.match(/\/comments\/([^/]+)/)?.[1]
  api.pathname += ".json"
  api.searchParams.set("raw_json", "1")

  const payload = id
    ? await readJson<Thread>(capture, api.href, fetcher, url =>
        isRedditHost(url.hostname) && url.pathname.endsWith(".json") &&
        url.pathname.match(/\/comments\/([^/.]+)/)?.[1] === id)
    : undefined
  const thread = Array.isArray(payload) ? payload : parseJson<Thread>(capture.html)
  let post = Array.isArray(thread) ? thread[0]?.data?.children?.[0]?.data : undefined
  let comments = Array.isArray(thread) ? listingComments(thread[1]) : []
  if (!post?.title) ({ post, comments } = capturedThread(document))
  if (!post?.title) return
  post = post.crosspost_parent_list?.[0] ?? post
  if (!post.title) return

  const target = webUrl(post.url, capture.url)
  const video = webUrl(post.video_url || post.media?.reddit_video?.fallback_url, capture.url) ||
    (target?.hostname === "v.redd.it" ? target : undefined)
  const preview = webUrl(decodeEntities(post.preview_image || post.preview?.images?.[0]?.source?.url || ""), capture.url)
  const hasSavedStory = () => target && !isRedditHost(target.hostname) &&
    (findLinked?.(target.href) || Object.hasOwn(capture.responses ?? {}, target.href))
  let html = ""
  let linkedArticle: Extracted["linkedArticle"]
  if (post.selftext_html) html = htmlBody(post.selftext_html)
  else if (post.selftext) html = `<p>${escapeHtml(post.selftext)}</p>`
  else if (target && /\.(?:jpe?g|png|webp|gif)$/i.test(target.pathname)) {
    html = `<p><img src="${escapeHtml(target.href)}" alt="${escapeHtml(post.title)}"></p>`
  } else if (video || (preview && !hasSavedStory())) {
    if (preview) html = `<p><img src="${escapeHtml(preview.href)}" alt="${escapeHtml(post.title)}"></p>`
    const link = video ?? target
    if (link) html += `<p><a href="${escapeHtml(link.href)}">${video ? "Open Reddit video" : "Open Reddit media"}</a></p>`
  } else if (target && target.href !== source.href) {
    const article = !isRedditHost(target.hostname) ? await linked(target.href) : undefined
    if (article) linkedArticle = {url:target.href, title:article.title, author:article.author}
    html = article?.html || `<p><a href="${escapeHtml(target.href)}">${escapeHtml(target.href)}</a></p>`
  }

  return {
    linkedArticle, title: post.title, author: byline(post.author) || "Reddit", tocTitle: "Post", discussionLayout: "nested",
    html: html + commentsHtml(comments, "Reddit Comments"),
  }
}
