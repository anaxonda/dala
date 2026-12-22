import { verificationAdvice, verificationPending } from "./verification.ts"
import { editorialAuthor, personalSiteName, publicationDetails, readableAuthor } from "./drivers/author.ts"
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
  findLinked?: (url:string) => Capture | undefined
  onLinked?: (capture:Capture) => void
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
    const readSaved = async (saved:Capture) => {
      const page = {...saved, url:saved.finalUrl || saved.url,
        html:saved.html ?? saved.responses?.[saved.url]}
      const article = await extractSource(page, fetcher, async () => undefined, {noComments:options.noComments})
      if (!article.html) return
      options.onLinked?.(saved)
      return article
    }
    const saved = options.findLinked?.(target.href)
    if (saved) return readSaved(saved)
    // A short link may only reveal the publisher URL on the normal fetch.
    // Do not probe redirects or send a second request just to match a queue.
    let redirected:Capture|undefined
    const get = fetcher && (async (address:string) => {
      const response = await fetcher(address)
      if (address === target.href && response.redirected && response.url) {
        redirected = options.findLinked?.(response.url)
      }
      return response
    })
    const article = await extractSource({url:target.href, responses:capture.responses}, get, async () => undefined,
      {noComments:options.noComments})
    if (redirected) return readSaved(redirected)
    if (article.html) return article
  }
  const finalUrl = webUrl(capture.finalUrl, capture.url)
  const page = finalUrl && capture.html ? {...capture, url:finalUrl.href} : capture
  const article = await extractSource(page, fetcher, linked, options)
  if (/^(?:attention required!.*cloudflare|sorry, you have been blocked|access denied)/i.test(article.title)) {
    throw new Error("The site blocked access. Open the article and add it after it loads.")
  }
  if (!article.html) throw new Error("No readable content found on this page.")
  return {...article, url:capture.url}
}

async function extractSource(
  capture: Capture, fetcher: Fetcher | undefined, linked: (url: string) => Promise<Article | undefined>,
  { forum, noComments, findLinked }: ExtractOptions,
): Promise<Article> {
  const source = new URL(capture.url)
  const savedHtml = capture.html ?? capture.responses?.[source.href]
  let document = savedHtml ? parseHtml(savedHtml) : undefined
  if (document && verificationPending(false,document)) {
    // The tab can still show the verification screen after a normal reload succeeds.
    // Only the extension can fetch on the user's selected cookie policy here.
    if (capture.via === "extension" && fetcher) {
      const fresh = await readResponse({url:source.href}, source.href, fetcher)
      if (fresh) {
        document = parseHtml(fresh)
        capture = {...capture, html:fresh}
      }
    }
    if (verificationPending(true,document)) throw Error(verificationAdvice)
  }
  let article: Extracted | undefined
  const hn = source.hostname === "news.ycombinator.com" && source.pathname.replace(/\/$/, "") === "/item"
  const reddit = isRedditHost(source.hostname)
  const youtube = isYouTube(source.hostname)
  if (hn) article = await extractHn(capture, document, linked, fetcher, noComments)
  else if (reddit) article = await extractReddit(capture, document, linked, fetcher, findLinked)
  else if (youtube) article = await extractYouTube(capture, document, fetcher)
  else if (isSubstack(capture, document)) article = await extractSubstack(capture, document, fetcher, noComments)

  if (!article?.html && !document) {
    let destination: string | undefined
    const get = fetcher && (async (url: string) => {
      const response = await fetcher(url)
      destination = response.url
      return response
    })
    const html = await readResponse(capture, source.href, get)
    const final = destination && webUrl(destination, source.href)
    if (html && final && final.href !== source.href) {
      return extractSource({...capture, url:final.href, html}, fetcher, linked, {forum, noComments, findLinked})
    }
    if (!html && capture.via === "extension" && !document) {
      throw Error(verificationAdvice)
    }
    if (html) {
      capture = { ...capture, html }
      document = parseHtml(html)
      if (verificationPending(false,document)) throw Error(verificationAdvice)
      if (hn) article = await extractHn(capture, document, linked, undefined, noComments)
      else if (reddit) article = await extractReddit(capture, document, linked, undefined, findLinked)
      else if (youtube) article = await extractYouTube(capture, document, fetcher)
      else if (isSubstack(capture, document)) article = await extractSubstack(capture, document, fetcher, noComments)
    }
  }

  if (youtube && !article?.html && (source.pathname === "/watch" || source.hostname === "youtu.be" ||
      /^\/(?:embed|v|live|shorts)\//.test(source.pathname))) {
    throw new Error("No transcript was available. Open the video’s transcript and add the page again.")
  }
  if (reddit && !article?.html && source.pathname.includes("/comments/")) {
    throw new Error("Reddit didn’t share this thread. Open it and add the page after the comments load.")
  }
  if (!article?.html && document) {
    if (forum || isForum(document)) article = await extractForum(capture, document, fetcher, forum)
    else if (hostMatches(source.hostname, "wordpress.com") || isWordPress(document)) {
      article = extractWordPress(document, source.href)
      article.author = editorialAuthor(document) ?? article.author
    }
  }
  const language = sourceLanguage(document)
  const publication = publicationDetails(document)
  if (article?.html) return { ...article, url: capture.url, language, ...publication, html: sanitizeArticle(article.html, source.href) }
  if (forum) throw new Error(`No forum posts found on the selected pages for ${source.href}`)
  if (document) {
    removeSkipLinks(document)
    article = extractGeneric(document, source.href)
    // Aeon supplies a separate cover rendition of the captioned lead.
    if (hostMatches(source.hostname,"aeon.co")) {
      const cover = webUrl(meta(document,"og:image"), source.href)
      const lead = webUrl(document.querySelector("main img[src]")?.getAttribute("src"), source.href)
      if (cover && lead && cover.origin === lead.origin && cover.pathname === lead.pathname &&
          cover.href !== lead.href) article.coverUrl = cover.href
    }
    const author = editorialAuthor(document) ?? readableAuthor(article.author)
    const personalName = author ? undefined : personalSiteName(document)
    return {
      ...article, url: capture.url, language, ...publication,
      title: personalName ?? article.title, author: author ?? personalName,
    }
  }
  return { title: source.href, url: capture.url, html: "" }
}

/** "Skip past newsletter promotion" and the "after newsletter promotion" it leads to are for screen readers, not the text. */
export function removeSkipLinks(document: Document): void {
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    if (!/^skip (?:past|over|to)\b.{0,60}$/i.test(link.textContent?.trim() ?? "")) continue
    let id = link.getAttribute("href")!.slice(1)
    try { id = decodeURIComponent(id) } catch { /* as written */ }
    const target = id ? document.getElementById(id) : null
    const ends = target && !target.querySelector("img") && /^after .{0,60}$/i.test(target.textContent?.trim() ?? "")
    // both ends inside one figure: the figure is the promotion itself (its form, its rules)
    const frame = link.closest("figure")
    if (ends && frame?.contains(target) && !frame.querySelector("figcaption")) frame.remove()
    else if (ends) target.remove()
    link.remove()
  }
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
