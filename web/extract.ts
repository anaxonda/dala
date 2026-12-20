import { editorialAuthor, personalSiteName, readableAuthor } from "./drivers/author.ts"
import { extractForum, isForum, type ForumOptions } from "./drivers/forum.ts"
import { extractGeneric, sanitizeArticle } from "./drivers/generic.ts"
import { extractHn } from "./drivers/hn.ts"
import { extractReddit, isRedditHost } from "./drivers/reddit.ts"
import { hostMatches, meta, parseHtml, readResponse, webUrl } from "./drivers/shared.ts"
import type { Extracted } from "./drivers/shared.ts"
import { extractSubstack, isSubstack } from "./drivers/substack.ts"
import { extractWordPress, isWordPress } from "./drivers/wordpress.ts"
import { extractYouTube, isYouTube } from "./drivers/youtube.ts"
import type { Article, Capture, Fetcher } from "./types.ts"

export interface ExtractOptions {
  forum?: ForumOptions
  commentsOnly?: boolean
  noComments?: boolean
}

export async function extract(capture: Capture, fetcher?: Fetcher, options: ExtractOptions = {}): Promise<Article> {
  const source = webUrl(capture.url, capture.url)
  if (!source) throw new Error("A valid HTTP or HTTPS article URL is required")

  const linked = async (url: string): Promise<Article | undefined> => {
    if (options.commentsOnly) return
    const target = webUrl(url, source.href)
    if (!target || target.href === source.href) return
    const article = await extractSource({ url: target.href, responses: capture.responses }, fetcher, async () => undefined,
      { noComments: options.noComments })
    if (article.html) return article
  }
  const article = await extractSource(capture, fetcher, linked, options)
  if (!article.html) throw new Error(`No readable content found for ${source.href}`)
  return article
}

async function extractSource(
  capture: Capture, fetcher: Fetcher | undefined, linked: (url: string) => Promise<Article | undefined>,
  { forum, noComments }: ExtractOptions,
): Promise<Article> {
  const source = new URL(capture.url)
  const savedHtml = capture.html ?? capture.responses?.[source.href]
  let document = savedHtml ? parseHtml(savedHtml) : undefined
  let article: Extracted | undefined
  const hn = source.hostname === "news.ycombinator.com" && source.pathname.replace(/\/$/, "") === "/item"
  const reddit = isRedditHost(source.hostname)
  const youtube = isYouTube(source.hostname)
  if (hn) article = await extractHn(capture, document, linked, fetcher, noComments)
  else if (reddit) article = await extractReddit(capture, document, linked, fetcher)
  else if (youtube) article = await extractYouTube(capture, document, fetcher)
  else if (isSubstack(capture, document)) article = await extractSubstack(capture, document, fetcher, noComments)

  if (!article?.html && !document) {
    const html = await readResponse(capture, source.href, fetcher)
    if (html) {
      capture = { ...capture, html }
      document = parseHtml(html)
      if (hn) article = await extractHn(capture, document, linked, undefined, noComments)
      else if (reddit) article = await extractReddit(capture, document, linked)
      else if (youtube) article = await extractYouTube(capture, document, fetcher)
      else if (isSubstack(capture, document)) article = await extractSubstack(capture, document, fetcher, noComments)
    }
  }

  if (!article?.html && document) {
    if (forum || isForum(document)) article = await extractForum(capture, document, fetcher, forum)
    else if (hostMatches(source.hostname, "wordpress.com") || isWordPress(document)) {
      article = extractWordPress(document, source.href)
      article.author = editorialAuthor(document) ?? article.author
    }
  }
  const language = sourceLanguage(document)
  const published = meta(document, "article:published_time") ?? meta(document, "datePublished")
    ?? meta(document, "date") ?? document?.querySelector("time[itemprop=datePublished], article header time[datetime]")?.getAttribute("datetime")
  const publicationDate = published?.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T ])/i)?.[1]
  const siteName = meta(document, "og:site_name")
  if (article?.html) return { ...article, url: capture.url, language, publicationDate, siteName, html: sanitizeArticle(article.html, source.href) }
  if (forum) throw new Error(`No forum posts found on the selected pages for ${source.href}`)
  if (document) {
    article = extractGeneric(document, source.href)
    const author = editorialAuthor(document) ?? readableAuthor(article.author)
    const personalName = author ? undefined : personalSiteName(document)
    return {
      ...article, url: capture.url, language, publicationDate, siteName,
      title: personalName ?? article.title, author: author ?? personalName,
    }
  }
  return { title: source.href, url: capture.url, html: "" }
}

function sourceLanguage(document: Document | undefined): string | undefined {
  const declared = document?.documentElement.getAttribute("lang")?.trim().replaceAll("_", "-")
  if (!declared) return
  try {
    return Intl.getCanonicalLocales(declared)[0]
  } catch {
    return
  }
}
