import { extract, type ExtractOptions } from "./extract.ts"
import { isYouTube } from "./drivers/youtube.ts"
import { parseHtml, readJson, readResponse, webUrl } from "./drivers/shared.ts"
import type { Article, Capture, Fetcher } from "./types.ts"

export interface ContentOptions extends Pick<ExtractOptions, "findLinked" | "onLinked"> {
  noComments?: boolean
  commentsOnly?: boolean
  hnComments?: boolean
  archive?: boolean
  forum?: boolean
  forumPages?: string
  maxForumPages?: number
  thumbnails?: boolean
  feed?: boolean
  startDate?: string
  endDate?: string
  newestFirst?: boolean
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

function addThumbnails(doc: Document, source: string) {
  const video = new URL(source)
  if (!isYouTube(video.hostname)) return
  const id = video.hostname === "youtu.be" ? video.pathname.split("/")[1]
    : video.searchParams.get("v") || video.pathname.match(/^\/(?:embed|v|live|shorts)\/([^/]+)/)?.[1]
  if (!id || !/^[\w-]+$/.test(id)) return
  const transcript = doc.querySelector(".transcript-body")
  if (!transcript) return
  const paragraphs = Array.from(transcript.querySelectorAll("p"))
  if (!paragraphs.length) return
  for (const index of [1, 2, 3]) {
    const img = doc.createElement("img")
    img.src = `https://img.youtube.com/vi/${id}/hq${index}.jpg`
    img.alt = `Video thumbnail ${index}`
    paragraphs[Math.floor((paragraphs.length - 1) * index / 4)].after(img)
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
  if (options.thumbnails && !options.commentsOnly) addThumbnails(doc, page.url)
  return { ...article, html: doc.body.innerHTML }
}

interface DatedLink {
  url: string
  date: number
}

function dateBound(value?: string, end = false): number | undefined {
  const raw = value?.trim()
  if (!raw) return
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw)
  if (!match) throw Error("Enter a date as YYYY, YYYY-MM, or YYYY-MM-DD.")
  const [, year, month = end ? "12" : "01", day = "01"] = match
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`)
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) {
    throw Error("Enter a valid calendar date.")
  }
  if (!end) return +date
  if (match[3]) date.setUTCDate(date.getUTCDate() + 1)
  else date.setUTCMonth(date.getUTCMonth() + 1)
  return +date - 1
}

function feedItems(body: string, feed: string): DatedLink[] | undefined {
  const xml = new DOMParser().parseFromString(body, "text/xml")
  if (!["rss", "feed", "RDF"].includes(xml.documentElement.localName)) return
  return Array.from(xml.getElementsByTagName("*")).filter(node =>
    node.localName === "item" || node.localName === "entry",
  ).flatMap(node => {
    const link = Array.from(node.children).find(child =>
      child.localName === "link" && [null, "alternate"].includes(child.getAttribute("rel")),
    )
    const url = webUrl(link?.getAttribute("href") || link?.textContent?.trim(), feed)
    const values = Array.from(node.children)
    const publication = values.find(child => ["pubDate", "published", "date"].includes(child.localName))
      ?? values.find(child => child.localName === "updated")
    const date = Date.parse(publication?.textContent?.trim() || "")
    return url && Number.isFinite(date) ? [{ url: url.href, date }] : []
  })
}

async function linksFromFeed(url: string, fetcher: Fetcher): Promise<DatedLink[]> {
  const page = { url }
  const body = await readResponse(page, url, fetcher)
  if (body) {
    const feed = feedItems(body, url)
    if (feed) return feed
  }
  const doc = parseHtml(body ?? "")
  const alternate = doc.querySelectorAll('link[rel~="alternate"][type="application/rss+xml"], link[rel~="alternate"][type="application/atom+xml"]')
  const candidates = [...Array.from(alternate, node => node.getAttribute("href")), "/feed", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml"]
  for (const candidate of new Set(candidates)) {
    const feed = webUrl(candidate, url)
    if (!feed || feed.href === url) continue
    const contents = await readResponse(page, feed.href, fetcher)
    const items = contents ? feedItems(contents, feed.href) : undefined
    if (items) return items
  }
  const listing = Array.from(doc.querySelectorAll("article")).flatMap(article => {
    const date = Date.parse(article.querySelector("time[datetime]")?.getAttribute("datetime") || "")
    const link = article.querySelector('a[rel~="bookmark"][href], h2 a[href], h3 a[href]')
    const target = webUrl(link?.getAttribute("href"), url)
    return target && Number.isFinite(date) ? [{ url: target.href, date }] : []
  })
  if (listing.length) return listing
  throw Error(`Dala couldn’t read a feed for ${url}. Try pasting the RSS or Atom link.`)
}

export async function discoverFeedLinks(urls: string[], options: ContentOptions, fetcher: Fetcher): Promise<string[]> {
  const start = dateBound(options.startDate)
  const end = dateBound(options.endDate, true)
  if (!options.feed && start === undefined && end === undefined) return urls
  if (start !== undefined && end !== undefined && start > end) throw Error("The start date must come before the end date.")
  const links = new Map<string, number>()
  for (const url of urls) {
    for (const post of await linksFromFeed(url, fetcher)) {
      if (post.date >= (start ?? -Infinity) && post.date <= (end ?? Infinity) && !links.has(post.url)) {
        links.set(post.url, post.date)
      }
    }
  }
  const direction = options.newestFirst ? -1 : 1
  return [...links].sort((a, b) => (a[1] - b[1]) * direction).map(([url]) => url)
}
