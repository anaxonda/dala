import { extract, type ExtractOptions } from "./extract.ts"
import { youtubeFrames, youtubeVideoId } from "./video.ts"
import { parseHtml, readJson, readResponse, webUrl } from "./drivers/shared.ts"
import type { Article, Capture, Fetcher } from "./types.ts"
import type { BlogOptions } from "./blog-discovery.ts"

export { discoverFeedLinks } from "./blog-discovery.ts"

export interface ContentOptions extends Pick<ExtractOptions, "findLinked" | "onLinked">, BlogOptions {
  noComments?: boolean
  commentsOnly?: boolean
  hnComments?: boolean
  archive?: boolean
  forum?: boolean
  forumPages?: string
  maxForumPages?: number
  thumbnails?: boolean
}

function forumOptions(options: ContentOptions): ExtractOptions["forum"] {
  const { forum, forumPages, maxForumPages } = options
  if (!forum && !forumPages?.trim() && maxForumPages === undefined) return
  const ranges = forumPages?.trim() ? forumPages.split(",").map(raw => {
    const match = raw.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    const first = Number(match?.[1])
    const last = Number(match?.[2] ?? first)
    if (![first, last].every(value => Number.isSafeInteger(value) && value > 0)) {
      throw Error("Enter page numbers or ranges, for example 1,3-5.")
    }
    return [Math.min(first, last), Math.max(first, last)] as const
  }) : undefined
  if (maxForumPages !== undefined && (!Number.isSafeInteger(maxForumPages) || maxForumPages < 1)) {
    throw Error("Enter a maximum number of forum pages of at least 1.")
  }
  if (maxForumPages !== undefined && ranges?.every(([first]) => first > maxForumPages)) {
    throw Error("Choose at least one page within the forum page limit.")
  }
  const lastSelected = ranges ? Math.max(...ranges.map(([, last]) => last)) : undefined
  return {
    includesPage: ranges ? page => ranges.some(([first, last]) => first <= page && page <= last) : undefined,
    lastPage: lastSelected === undefined ? maxForumPages : Math.min(lastSelected, maxForumPages ?? lastSelected),
  }
}

const blockedTitles = /^(?:just a moment|attention required|access denied|forbidden|request blocked|verify (?:you are|that you are) human)\b/i

async function extractWithArchive(capture: Capture, options: ExtractOptions, fetcher?: Fetcher): Promise<Article> {
  try {
    const article = await extract(capture, fetcher, options)
    if (!blockedTitles.test(article.title)) return article
  } catch { /* Try the saved copy when extraction of the live page fails. */ }

  const lookup = new URL("https://archive.org/wayback/available")
  lookup.searchParams.set("url", capture.url)
  const snapshots = await readJson<{ archived_snapshots?: { closest?: { available?: boolean; status?: string; url?: string } } }>(
    capture, lookup.href, fetcher,
  )
  const match = snapshots?.archived_snapshots?.closest
  const archived = webUrl(match?.url, lookup.href)
  if (match?.available && (match.status ?? "200") === "200" &&
      archived?.hostname === "web.archive.org" && /^\/web\/\d+\//.test(archived.pathname)) {
    archived.protocol = "https:"
    const html = await readResponse(capture, archived.href, fetcher)
    if (html) {
      const doc = parseHtml(html)
      doc.querySelectorAll("#wm-ipp-base, #wm-ipp-print").forEach(node => node.remove())
      return extract({ ...capture, html: doc.documentElement.outerHTML }, fetcher, options)
    }
  }
  throw Error("Dala couldn’t read the live page or find an available Archive.org copy.")
}

function storyKey(url: URL): string {
  const query = new URLSearchParams()
  const tracking = /^(utm_|(?:fbclid|gclid|mc_cid|mc_eid)$)/i
  for (const [name, value] of url.searchParams) {
    if (!tracking.test(name)) query.append(name, value)
  }
  query.sort()
  return url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/$/, "") + "?" + query
}

async function hnDiscussion(page: Capture, fetcher?: Fetcher): Promise<Element | undefined> {
  const target = new URL(page.url)
  if (target.hostname === "news.ycombinator.com") return
  target.hash = ""
  const lookup = new URL("https://hn.algolia.com/api/v1/search")
  lookup.searchParams.set("tags", "story")
  lookup.searchParams.set("restrictSearchableAttributes", "url")
  lookup.searchParams.set("query", target.href)
  interface Story {
    url?: string
    objectID?: string
    num_comments?: number
    points?: number
  }
  const result = await readJson<{ hits?: Story[] }>(page, lookup.href, fetcher)
  const hits = Array.isArray(result?.hits) ? result.hits : []
  const stories = hits.filter(hit => {
    const candidate = webUrl(hit.url, target.href)
    return candidate && /^\d+$/.test(hit.objectID ?? "") && storyKey(candidate) === storyKey(target)
  }).sort((a, b) => (b.num_comments ?? 0) - (a.num_comments ?? 0) || (b.points ?? 0) - (a.points ?? 0))
  for (const story of stories.slice(0, 3)) {
    const url = "https://news.ycombinator.com/item?id=" + story.objectID
    try {
      const thread = await extract({ url, responses: page.responses }, fetcher, { commentsOnly: true })
      const discussion = parseHtml(thread.html).querySelector(".hn-comments")
      if (discussion) return discussion
    } catch { /* Another search result may have a readable discussion. */ }
  }
}

function addThumbnails(doc: Document, page: Capture) {
  const id = youtubeVideoId(new URL(page.url))
  if (!id) return
  const transcript = doc.querySelector(".transcript-body")
  if (!transcript) return
  const paragraphs: Element[] = Array.from(transcript.querySelectorAll("p"))
  if (!paragraphs.length) return
  const frames = youtubeFrames(page.url, page.images)
  const timeline = paragraphs.flatMap((paragraph, index) => {
    const timestamp = paragraph.querySelector(".youtube-timestamp")?.getAttribute("href")?.match(/[?&]t=(\d+)s/)
    return timestamp ? [{ index, seconds: Number(timestamp[1]) }] : []
  }).reverse()
  const illustrations = frames.length ? frames.map(({ src, seconds }) => ({
    src,
    index: timeline.find(item => item.seconds <= seconds)?.index ?? 0,
    alt: `Video frame at ${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`,
  })) : [1, 2, 3].map(number => ({
    src: `https://img.youtube.com/vi/${id}/hq${number}.jpg`,
    index: Math.floor((paragraphs.length - 1) * number / 4),
    alt: `Video thumbnail ${number}`,
  }))
  for (const { src, index, alt } of illustrations) {
    const img = doc.createElement("img")
    img.src = src
    img.alt = alt
    paragraphs[index].after(img)
    paragraphs[index] = img
  }
}

export async function extractWithContent(page: Capture, options: ContentOptions, fetcher?: Fetcher): Promise<Article> {
  if (options.noComments && options.commentsOnly) throw Error("Choose either No comments or Comments only.")
  const extraction: ExtractOptions = {
    findLinked: options.findLinked, onLinked: options.onLinked,
    forum: forumOptions(options), commentsOnly: options.commentsOnly, noComments: options.noComments,
  }
  let article = options.archive
    ? await extractWithArchive(page, extraction, fetcher)
    : await extract(page, fetcher, extraction)
  if (!options.noComments && !options.commentsOnly && !options.hnComments && !options.thumbnails) return article

  const doc = parseHtml(article.html)
  if (options.hnComments && !options.noComments) {
    const discussion = await hnDiscussion(page, fetcher)
    if (discussion) {
      doc.body.append(discussion)
      article = { ...article, discussionLayout: article.discussionLayout ?? "nested" }
    }
  }
  const comments = "section.comments, .forum-post"
  if (options.commentsOnly) {
    const discussions = Array.from(doc.body.querySelectorAll(comments))
    if (!discussions.length) throw Error("No comments were found for this page.")
    doc.body.replaceChildren(...discussions)
    article = { ...article, linkedArticle: undefined, missingLinkedArticle: undefined }
  }
  if (options.noComments) {
    doc.body.querySelectorAll("section.comments").forEach(node => node.remove())
    const posts = doc.body.querySelectorAll(".forum-post")
    if (posts.length) doc.body.replaceChildren(posts[0])
  }
  if (options.thumbnails && !options.commentsOnly) addThumbnails(doc, page)
  return { ...article, html: doc.body.innerHTML }
}
