import { meta, parseHtml, parseJson, webUrl } from "./drivers/shared.ts"
import { isSubstack } from "./drivers/substack.ts"
import type { Fetcher } from "./types.ts"

export interface BlogOptions {
  feed?: boolean
  startDate?: string
  endDate?: string
  newestFirst?: boolean
}

interface DatedLink {
  url: string
  date: number
}

interface DateRange {
  start?: number
  end?: number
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

function inRange(post: DatedLink, { start, end }: DateRange): boolean {
  return post.date >= (start ?? -Infinity) && post.date <= (end ?? Infinity)
}

function coversRange(posts: DatedLink[], range: DateRange): boolean {
  const start = range.start
  return posts.some(post => inRange(post, range)) &&
    (start === undefined || posts.some(post => post.date <= start))
}

function elements(node: Element, name: string): Element[] {
  return Array.from(node.children).filter(child => child.localName === name)
}

function field(node: Element, name: string): string | undefined {
  return elements(node, name)[0]?.textContent?.trim()
}

function linkDate(url: URL | undefined, ...values: (string | null | undefined)[]): DatedLink[] {
  if (!url) return []
  for (const value of values) {
    const date = typeof value === "string" ? Date.parse(value) : NaN
    if (Number.isFinite(date)) return [{ url: url.href, date }]
  }
  return []
}

function feedItems(body: string, feed: URL): DatedLink[] | undefined {
  if (!/<(?:rss|feed|(?:rdf:)?RDF)\b/.test(body)) return
  const xml = new DOMParser().parseFromString(body, "text/xml")
  if (!["rss", "feed", "RDF"].includes(xml.documentElement?.localName)) return
  return Array.from(xml.getElementsByTagName("*")).filter(node =>
    node.localName === "item" || node.localName === "entry",
  ).flatMap(node => {
    const link = elements(node, "link").find(child => [null, "alternate"].includes(child.getAttribute("rel")))
    const url = webUrl(link?.getAttribute("href") || link?.textContent?.trim(), feed.href)
    if (url) url.hash = ""
    return linkDate(url, field(node, "pubDate"), field(node, "published"), field(node, "date"), field(node, "updated"))
  })
}

interface Resource {
  url: URL
  body: string
  headers: Headers
}

const maxRequests = 60
const maxBodyLength = 5 * 1024 * 1024

class BlogSource {
  readonly entry: URL
  private readonly fetcher: Fetcher
  private readonly requested = new Set<string>()

  constructor(entry: URL, fetcher: Fetcher) {
    this.entry = entry
    this.fetcher = fetcher
  }

  url(value: unknown, base = this.entry): URL | undefined {
    const url = webUrl(typeof value === "string" ? value : undefined, base.href)
    if (url?.origin !== this.entry.origin) return
    url.hash = ""
    return url
  }

  async read(url: URL): Promise<Resource | undefined> {
    if (url.origin !== this.entry.origin || this.requested.size >= maxRequests || this.requested.has(url.href)) return
    this.requested.add(url.href)
    return this.request(url)
  }

  private async request(url: URL): Promise<Resource | undefined> {
    let response: Response
    try {
      response = await this.fetcher(url.href)
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error
      return
    }

    const final = response.url ? this.url(response.url) : url
    if (!response.ok || !final || Number(response.headers.get("content-length")) > maxBodyLength) {
      await response.body?.cancel().catch(() => {})
      return
    }
    const reader = response.body?.getReader()
    if (!reader) return
    const decoder = new TextDecoder()
    let body = ""
    let length = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        length += value.byteLength
        if (length > maxBodyLength) {
          await reader.cancel().catch(() => {})
          return
        }
        body += decoder.decode(value, { stream: true })
      }
      return { url: final, body: body + decoder.decode(), headers: response.headers }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error
      return
    } finally {
      reader.releaseLock()
    }
  }
}

const apiPageSize = 50
const maxApiPages = 10

interface ApiPost {
  url?: string
  link?: string
  canonical_url?: string
  slug?: string
  date_gmt?: string
  date?: string
  published_at?: string
  post_date?: string
}

async function apiLinks(
  source: BlogSource,
  base: URL,
  kind: "wordpress" | "ghost" | "substack",
): Promise<DatedLink[]> {
  const result: DatedLink[] = []
  const seen = new Set<string>()
  let offset = 0
  for (let page = 1; page <= maxApiPages; page++) {
    const endpoint = new URL(base)
    switch (kind) {
      case "wordpress":
        endpoint.searchParams.set("per_page", String(apiPageSize))
        endpoint.searchParams.set("page", String(page))
        endpoint.searchParams.set("_fields", "link,date_gmt,date")
        break
      case "ghost":
        endpoint.searchParams.set("limit", String(apiPageSize))
        endpoint.searchParams.set("page", String(page))
        endpoint.searchParams.set("fields", "url,published_at")
        break
      case "substack":
        endpoint.searchParams.set("sort", "new")
        endpoint.searchParams.set("limit", String(apiPageSize))
        endpoint.searchParams.set("offset", String(offset))
        break
    }
    const resource = await source.read(endpoint)
    const payload = parseJson<ApiPost[] | {
      posts?: ApiPost[]
      meta?: { pagination?: { next?: number | null } }
    }>(resource?.body)
    const posts = Array.isArray(payload) ? payload : payload?.posts
    if (!Array.isArray(posts) || !posts.length) break
    let added = false
    for (const post of posts) {
      if (!post || typeof post !== "object") continue
      const slug = typeof post.slug === "string" ? encodeURIComponent(post.slug) : undefined
      const url = source.url(post.canonical_url ?? post.link ?? post.url) ??
        (kind === "substack" && slug ? source.url(`/p/${slug}`) : undefined)
      const gmt = typeof post.date_gmt === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(post.date_gmt)
        ? post.date_gmt + "Z" : post.date_gmt
      for (const link of linkDate(url, gmt, post.date, post.published_at, post.post_date)) {
        if (seen.has(link.url)) continue
        seen.add(link.url)
        result.push(link)
        added = true
      }
    }
    const total = Number(resource?.headers.get("x-wp-totalpages"))
    const ghostNext = Array.isArray(payload) ? undefined : payload?.meta?.pagination?.next
    if (!added || (kind === "wordpress" && total > 0 && page >= total) || ghostNext === null) break
    offset += posts.length
    if (kind !== "substack" && posts.length < apiPageSize && !(total > page || ghostNext === page + 1)) break
  }
  return result
}

function wordpressApi(source: BlogSource, doc: Document, base: URL): URL {
  const endpoint = source.url(doc.querySelector('link[rel="https://api.w.org/"]')?.getAttribute("href"), base)
  if (!endpoint) return new URL("/wp-json/wp/v2/posts", base.origin)
  const route = endpoint.searchParams.get("rest_route")
  endpoint.search = ""
  if (route === "/") {
    endpoint.searchParams.set("rest_route", "/wp/v2/posts")
  } else {
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/wp/v2/posts"
  }
  return endpoint
}

function ghostApi(source: BlogSource, doc: Document, base: URL): URL | undefined {
  for (const script of doc.querySelectorAll("script[data-key][data-ghost], script[data-key][data-ghost-search]")) {
    const key = script.getAttribute("data-key")
    const target = source.url(script.getAttribute("data-ghost") || script.getAttribute("data-ghost-search"), base)
    if (!target || !key || !/^[a-f0-9]{26}$/i.test(key)) continue
    target.search = ""
    target.pathname = target.pathname.replace(/\/+$/, "") + "/ghost/api/content/posts/"
    target.searchParams.set("key", key)
    return target
  }
}

function listLinks(source: BlogSource, doc: Document, base: URL): DatedLink[] {
  const selectors = "article, .hentry, .post-preview, .post-card, .archive li, .posts li"
  return Array.from(doc.querySelectorAll(selectors)).flatMap(article => {
    const link = article.querySelector('a[rel~="bookmark"][href], h2 a[href], h3 a[href], a.post-card-link[href]')
      ?? article.querySelector("a[href]")
    const url = source.url(link?.getAttribute("href"), base)
    if (url?.href === base.href) return []
    const time = article.querySelector("time[datetime], [itemprop='datePublished']")
    return linkDate(url, time?.getAttribute("datetime"), time?.getAttribute("content"), time?.textContent)
  })
}

function archivePages(source: BlogSource, doc: Document, base: URL): URL[] {
  const candidates = doc.querySelectorAll(
    'link[rel~="next"][href], a[rel~="next"][href], .pagination a[href], ' +
    'a.pagination-next[href], a.next.page-numbers[href], a.older-posts[href], nav a[href], header a[href]',
  )
  return Array.from(candidates).flatMap(link => {
    const url = source.url(link.getAttribute("href"), base)
    if (!url || url.href === base.href) return []
    const continuation = link.matches('[rel~="next"], .pagination a, .pagination-next, .next.page-numbers, .older-posts')
    const recognized = /(?:^|\/)(?:archive[s]?|blog|posts|articles)\/?$/i.test(url.pathname) ||
      /\/page\/\d+\/?$/.test(url.pathname) || url.searchParams.has("paged") || url.searchParams.has("page")
    return continuation || recognized ? [url] : []
  })
}

async function crawlArchives(source: BlogSource, doc: Document, base: URL): Promise<DatedLink[]> {
  const posts = listLinks(source, doc, base)
  const queue = new Map(archivePages(source, doc, base).map(url => [url.href, url]))
  for (const path of ["/archive", "/archives", "/blog"]) {
    const url = new URL(path, base)
    if (url.href !== base.href) queue.set(url.href, url)
  }
  const visited = new Set([base.href, source.entry.href])
  for (const url of queue.values()) {
    if (visited.size >= 14) break
    if (visited.has(url.href)) continue
    visited.add(url.href)
    const page = await source.read(url)
    if (!page?.body) continue
    visited.add(page.url.href)
    const listing = parseHtml(page.body)
    posts.push(...listLinks(source, listing, page.url))
    for (const next of archivePages(source, listing, page.url)) queue.set(next.href, next)
  }
  return posts
}

function sitemapArticle(url: URL): boolean {
  return url.pathname !== "/" && !/(?:^|\/)(?:category|tag|author|topics|page|archive[s]?|wp-admin|wp-content|wp-json)(?:\/|$)/i.test(url.pathname) &&
    !/\.(?:xml|txt|jpg|jpeg|png|gif|webp|svg|pdf|zip|gz)$/i.test(url.pathname)
}

function dateFromPath(url: URL): string | undefined {
  const match = /\/(\d{4})\/(\d\d)\/(\d\d)\/[^/]/.exec(url.pathname)
  if (match) return match.slice(1).join("-")
}

async function sitemapLinks(source: BlogSource, initial: Resource | undefined): Promise<DatedLink[]> {
  const queue = new Map<string, URL>()
  const add = (url: URL | undefined) => { if (url) queue.set(url.href, url) }
  if (initial && /<(?:urlset|sitemapindex)\b/i.test(initial.body)) add(initial.url)
  const robots = await source.read(new URL("/robots.txt", source.entry))
  for (const path of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) add(new URL(path, source.entry))
  for (const match of robots?.body.matchAll(/^\s*Sitemap:\s*(\S+)/gim) ?? []) {
    add(source.url(match[1]))
    if (queue.size === 8) break
  }
  const dated: DatedLink[] = []
  const undated = new Map<string, URL>()
  let sitemapCount = 0
  for (const target of queue.values()) {
    if (++sitemapCount > 14) break
    const sitemap = target.href === initial?.url.href ? initial : await source.read(target)
    if (!sitemap || !/<(?:urlset|sitemapindex)\b/i.test(sitemap.body)) continue
    const root = new DOMParser().parseFromString(sitemap.body, "text/xml").documentElement
    if (root?.localName === "sitemapindex") {
      for (const sitemap of elements(root, "sitemap")) {
        const url = source.url(field(sitemap, "loc"), target)
        if (url && !/(?:^|[-_/])(?:tags?|categories|taxonomies|users|authors)(?:[-_./]|$)/i.test(url.pathname)) add(url)
      }
    }
    if (root?.localName !== "urlset") continue
    for (const item of elements(root, "url")) {
      const url = source.url(field(item, "loc"), sitemap.url)
      if (!url || url.href === source.entry.href || !sitemapArticle(url)) continue
      const news = elements(item, "news")[0]
      const links = linkDate(url, news && field(news, "publication_date"), dateFromPath(url), field(item, "lastmod"))
      dated.push(...links)
      if (!links.length) undated.set(url.href, url)
    }
  }
  for (const url of [...undated.values()].slice(0, 15)) {
    const resource = await source.read(url)
    if (!resource?.body) continue
    const doc = parseHtml(resource.body)
    const article = doc.querySelector("article, main")
    dated.push(...linkDate(resource.url, meta(doc, "article:published_time"), meta(doc, "datePublished"),
      doc.querySelector("[itemprop='datePublished']")?.getAttribute("content"),
      article?.querySelector("time[datetime]")?.getAttribute("datetime")))
  }
  return dated
}

async function blogPosts(address: string, range: DateRange, fetcher: Fetcher): Promise<DatedLink[]> {
  const entry = webUrl(address, address)
  if (!entry) throw Error("Enter a valid web link for the blog or feed.")
  entry.hash = ""
  const source = new BlogSource(entry, fetcher)
  const initial = await source.read(entry)
  const initialFeed = initial && feedItems(initial.body, initial.url)
  if (initialFeed?.some(post => inRange(post, range))) return initialFeed
  const home = initialFeed ? await source.read(new URL("/", entry)) : initial
  const base = home?.url ?? (initialFeed ? new URL("/", entry) : entry)
  const doc = parseHtml(home?.body ?? "")
  const alternate = doc.querySelectorAll('link[rel~="alternate"][type="application/rss+xml"], link[rel~="alternate"][type="application/atom+xml"]')
  const candidates = new Set([
    ...Array.from(alternate, node => node.getAttribute("href")).slice(0, 6),
    "/feed", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml",
  ])
  let foundFeed = initialFeed !== undefined
  const feedPosts: DatedLink[] = initialFeed ?? []
  for (const candidate of candidates) {
    const url = source.url(candidate, base)
    if (!url || url.href === base.href || url.href === entry.href) continue
    const feed = await source.read(url)
    const items = feed && feedItems(feed.body, feed.url)
    if (!items) continue
    const local = items.filter(item => source.url(item.url))
    if (coversRange(local, range)) return local
    foundFeed = true
    feedPosts.push(...local)
  }

  const ghost = ghostApi(source, doc, base)
  const api = isSubstack({ url: base.href }, doc) ||
      /\bsubstack\b/i.test(meta(doc, "generator") ?? "") ||
      doc.querySelector('script[src*="substackcdn.com/"]')
    ? await apiLinks(source, new URL("/api/v1/archive", base), "substack")
    : ghost ? await apiLinks(source, ghost, "ghost")
    : await apiLinks(source, wordpressApi(source, doc, base), "wordpress")
  if (coversRange(api, range)) return [...api, ...feedPosts]

  const listing = await crawlArchives(source, doc, base)
  const maps = await sitemapLinks(source, initial)
  const posts = [...api, ...feedPosts, ...listing, ...maps]
  if (!posts.length && !foundFeed) {
    throw Error(`Dala couldn’t find dated posts for ${entry.origin}. Try the RSS or Atom feed directly.`)
  }
  return posts
}

export async function discoverFeedLinks(urls: string[], options: BlogOptions, fetcher: Fetcher): Promise<string[]> {
  const start = dateBound(options.startDate)
  const end = dateBound(options.endDate, true)
  if (!options.feed && start === undefined && end === undefined) return urls
  if (start !== undefined && end !== undefined && start > end) throw Error("The start date must come before the end date.")
  const range = { start, end }
  const links = new Map<string, number>()
  for (const url of urls) {
    const seen = new Set<string>()
    for (const post of await blogPosts(url, range, fetcher)) {
      if (seen.has(post.url)) continue
      seen.add(post.url)
      if (inRange(post, range) && !links.has(post.url)) links.set(post.url, post.date)
    }
  }
  const direction = options.newestFirst ? -1 : 1
  return [...links].sort((a, b) => (a[1] - b[1]) * direction).map(([url]) => url)
}
