import type { Capture, Fetcher } from "../types.ts"
import {
  articleTitle, commentsHtml, escapeHtml, hostMatches, meta, parseJson, plainText, readJson,
} from "./shared.ts"
import type { Comment, Extracted } from "./shared.ts"

interface SubstackPost {
  id?: string | number
  title?: string
  body_html?: string
  publishedBylines?: { name?: string }[]
  publication?: { subdomain?: string }
}
interface SubstackComment {
  name?: string
  user?: { name?: string }
  body_html?: string
  body?: string
  children?: SubstackComment[]
}
type CommentPage = SubstackComment[] | { comments?: SubstackComment[]; has_more?: boolean }

function preloadedPost(capture: Capture): SubstackPost | undefined {
  const match = capture.html?.match(/window\._preloads\s*=\s*JSON\.parse\(\s*("(?:[^"\\]|\\[\s\S])*")\s*\)/)
  const payload = parseJson<string>(match?.[1])
  return typeof payload === "string" ? parseJson<{ post?: SubstackPost }>(payload)?.post : undefined
}

export function isSubstack(capture: Capture, doc?: Document): boolean {
  return hostMatches(new URL(capture.url).hostname, "substack.com") ||
    Boolean(doc?.querySelector(".dt-post-body .body.markup") || meta(doc, "substack:post_id") || preloadedPost(capture)?.id)
}

export async function extractSubstack(
  capture: Capture, doc: Document | undefined, fetcher?: Fetcher,
  noComments = false,
): Promise<Extracted | undefined> {
  const source = new URL(capture.url)
  const slug = source.pathname.match(/\/(?:p|in)\/([^/]+)/)?.[1]
  const apiPath = `/api/v1/posts/${slug}`
  let post = preloadedPost(capture)
  // Custom domains can expose the complete post but no API metadata.
  // Retain rendered section headings and avoid a redundant cross-site request.
  const rendered = doc?.querySelector(".dt-post-body .body.markup")
  if (slug && (!rendered || post || meta(doc, "substack:post_id"))) {
    post = await readJson<SubstackPost>(capture, `${source.origin}${apiPath}`, fetcher,
      url => (url.origin === source.origin || hostMatches(url.hostname, "substack.com")) &&
        url.pathname === apiPath) ?? post
  }
  const title = post?.title || articleTitle(doc)
  const body = rendered ?? doc?.querySelector(".body.markup") ?? doc?.querySelector(".available-content, .post-content") ?? doc?.querySelector("article")
  if (!title) return

  const id = String(post?.id || meta(doc, "substack:post_id") || "")
  const comments: SubstackComment[] = []
  if (!noComments && /^\d+$/.test(id)) {
    const path = `/api/v1/posts/${id}/comments`
    const alternate = `/api/v1/post/${id}/comments`
    const publication = post?.publication?.subdomain
    const origins = [source.origin]
    if (publication && /^[a-z\d-]+$/i.test(publication)) origins.push(`https://${publication}.substack.com`)
    for (const origin of new Set(origins)) {
      for (const endpoint of [path, alternate]) {
        let offset = 0
        for (let page = 0; page < 20; page++) {
          const url = `${origin}${endpoint}?limit=50&offset=${offset}&sort=new`
          const result: CommentPage | undefined = await readJson<CommentPage>(capture, url, fetcher,
            candidate => candidate.origin === origin && candidate.pathname === endpoint &&
              Number(candidate.searchParams.get("offset") || "0") === offset &&
              candidate.searchParams.get("limit") !== "1")
          const batch = Array.isArray(result) ? result : result?.comments
          if (!Array.isArray(batch) || !batch.length) break
          comments.push(...batch)
          if (Array.isArray(result) || !result?.has_more) break
          offset += batch.length
        }
        if (comments.length) break
      }
      if (comments.length) break
    }
  }
  function normalize(items: SubstackComment[], depth = 0): Comment[] {
    if (depth >= 40) return []
    return items.flatMap(item => item ? [{
      author: item.name || item.user?.name,
      html: item.body_html || (item.body ? `<p>${escapeHtml(item.body)}</p>` : undefined),
      replies: Array.isArray(item.children) ? normalize(item.children, depth + 1) : [],
    }] : [])
  }
  const subtitle = rendered && doc?.querySelector(".post-title + .subtitle")?.textContent?.trim()
  const heading = subtitle && /[\p{L}\p{N}]/u.test(subtitle) ? `<p><em>${escapeHtml(subtitle)}</em></p>` : ""
  const text = post?.body_html || body?.innerHTML || ""
  const byline = body?.closest("article")?.querySelector(".post-header .byline-wrapper")
  let portraitCredit = ""
  // The byline sits outside the post body. Carry over its portraits without
  // copying engagement widgets or comment avatars from elsewhere on the page.
  if (byline && (post?.body_html || !body?.contains(byline))) {
    const portraits = Array.from(byline.querySelectorAll("img"), img => img.closest("picture") ?? img)
    if (portraits.length) {
      const names = [...new Set(Array.from(byline.querySelectorAll("a[href]"), plainText).filter(Boolean))]
      const credit = [names.join(", "), plainText(byline.querySelector("time"))].filter(Boolean).join(" · ")
      portraitCredit = `<p class="post-byline">${portraits.map(portrait => portrait.outerHTML).join(" ")} ${escapeHtml(credit)}</p>`
    }
  }
  const html = (text && heading + portraitCredit + text) + commentsHtml(normalize(comments), "Substack Comments")
  return html ? {
    title, author: post?.publishedBylines?.[0]?.name || meta(doc, "author") || "Substack",
    tocTitle: comments.length ? "Article" : title, discussionLayout: "nested", html,
  } : undefined
}
