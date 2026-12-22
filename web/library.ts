import {fromPdf,isPdf,readPdf} from './pdf.ts'
export {fromPdf}
// The public module creates this engine lazily, with a private DOM in workers.
import { isSetupPage, setupAdvice } from "./setup-page.ts"
import { withSummary } from "./capture-summary.ts"
import { discoverFeedLinks, extractWithContent, type ContentOptions } from "./content.ts"
import { makeBook } from "./epub.ts"
import { renderPrintHtml, type PdfPageSize } from "./output.ts"
import { summarize, translate, type TranslationOptions } from "./translate.ts"
import type { Article, Capture, Fetcher } from "./types.ts"

import { linkedQueue } from "./linked.ts"
export { linkedStatus } from "./linked.ts"
import { isRelayFetcher, relayAdvice } from "./relay.ts"
export { relay } from "./relay.ts"
export { extensionFetcher } from "./extension-fetcher.ts"
export { printCss } from "./output.ts"

interface Job {
  onProgress?: (done: number, total: number, message: string) => void
  signal?: AbortSignal
  fetcher?: (url: string, init: RequestInit) => Promise<Response>
}
type Service = Partial<TranslationOptions> & {provider: string}
interface Options extends Job {
  title?: string
  comments?: "all" | "only" | "none"
  hnLookup?: boolean
  thumbnails?: boolean
  archive?: boolean
  images?: "full" | "balanced" | "compact" | "none"
  grayscale?: boolean
  dates?: {start?: string, end?: string, newestFirst?: boolean}
  forum?: boolean | {pages?: string, maxPages?: number}
  summary?: Service | boolean
  translation?: Service & {targetLanguage?: string}
}

function failure(code: string, message: string) {
  return Object.assign(new Error(message), {code})
}

function check(job: Job) {
  if (job.signal?.aborted) throw failure("cancelled", "Cancelled.")
}

async function run<T>(job: Job, action: () => Promise<T>) {
  check(job)
  try {
    const value = await action()
    check(job)
    return value
  } catch (error) {
    check(job)
    if (error instanceof Error && "code" in error && typeof error.code === "string") throw error
    const message = error instanceof Error ? error.message : "Could not make the book."
    const code = /429|rate limit/i.test(message) ? "rate-limit" : /402|credit/i.test(message) ? "credit"
      : /401|API key/i.test(message) ? "key" : "content"
    throw failure(code, message)
  }
}

function source(value: string) {
  try {
    const url = new URL(value)
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url
  } catch { /* Give the same advice for invalid and unsupported links. */ }
  throw failure("url", "Enter a full web address starting with https:// or http://.")
}

function network(job: Job): Fetcher {
  const limited = new Set<string>()
  return async value => {
    check(job)
    const url = source(value)
    const tooMany = () => failure("rate-limit", "This site needs a break. Try again later.")
    if (limited.has(url.host)) throw tooMany()
    const timeout = AbortSignal.timeout(20000)
    const signal = job.signal ? AbortSignal.any([job.signal, timeout]) : timeout
    const response = await (job.fetcher ?? fetch)(url.href, {
      signal: job.fetcher && isRelayFetcher(job.fetcher) ? job.signal : signal, credentials:"omit", referrerPolicy:"no-referrer",
    })
    if (response.status === 429) {
      limited.add(url.host)
      throw tooMany()
    }
    check(job)
    return response
  }
}

export async function capture(value: string, job: Job = {}): Promise<Capture> {
  return run(job, async () => {
    const url = source(value)
    if (isSetupPage(url)) throw failure("cors", setupAdvice)
    const get = network(job)
    job.onProgress?.(0, 1, "Reading the page")
    try {
      const item = url.hostname === "news.ycombinator.com" && url.pathname === "/item" && url.searchParams.get("id")
      const api = item && /^\d+$/.test(item) ? "https://hn.algolia.com/api/v1/items/" + item : undefined
      const response = await get(api ?? url.href)
      if (!response.ok) throw Error()
      if(isPdf(response)) return await readPdf(response,{...job,url:url.href})
      const body = await response.text()
      if (!body.trim()) throw Error()
      job.onProgress?.(1, 1, "Page added")
      return withSummary({url:url.href, via:"paste", ...(api ? {responses:{[api]:body}} : {html:body, finalUrl:response.url || url.href})})
    } catch (error) {
      check(job)
      if (error instanceof Error && "code" in error && typeof error.code === "string" &&
          (error.code === "pdf" || error.code === "rate-limit" || error.code.startsWith("relay-"))) throw error
      throw failure("cors", "This page could not be read here. " + (relayAdvice(job.fetcher) ?? "Open it and use the bookmark or the Dala extension."))
    }
  })
}

function service(options: Service, target?: string): TranslationOptions {
  return {model:"", key:"", endpoint:"", language:target ?? "", scope:"article-captions", display:"underneath",
          ...options, llmProvider:undefined, cache:false}
}

export async function makeEpub(captures: Capture[], options: Options = {}) {
  return run(options, async () => {
    if (!captures.length) throw failure("empty", "Add at least one page.")
    const get = network(options)
    const forum = typeof options.forum === "object" ? options.forum : undefined
    const content: ContentOptions = {
      noComments:options.comments === "none", commentsOnly:options.comments === "only",
      hnComments:options.hnLookup, archive:options.archive, thumbnails:options.thumbnails,
      forum:!!options.forum, forumPages:forum?.pages, maxForumPages:forum?.maxPages,
      feed:!!options.dates, startDate:options.dates?.start, endDate:options.dates?.end,
      newestFirst:options.dates?.newestFirst,
    }
    const saved = new Map(captures.map(page => [source(page.url).href, page]))
    const pages = options.dates
      ? (await discoverFeedLinks([...saved.keys()], content, async url => {
          const html = saved.get(url)?.html
          return html ? new Response(html) : get(url)
        })).map(url => saved.get(url) ?? {url})
      : captures
    const labels = {article:"The linked article", page:"A page", images:"Pictures"}
    const omitted: {url:string, what:keyof typeof labels, why:string}[] = []
    const chapters: {page:Capture, article:Article}[] = []
    const total = pages.length + 1
    const translation = options.translation && service(options.translation, options.translation.targetLanguage)
    const summary = options.summary === true ? translation : options.summary || undefined
    if (options.summary && !summary) throw failure("key", "Choose an AI service and enter your key for summaries.")
    const queue = linkedQueue(pages)
    for (const [index, page] of queue.work.entries()) {
      if (queue.used.has(page)) continue
      let linked:Capture|undefined
      options.onProgress?.(index, total, "Reading " + page.url)
      check(options)
      let articles: Article[]
      try {
        if (isSetupPage(source(page.url)) && (!page.html || page.via === "paste")) throw failure("cors", setupAdvice)
        if(page.pdfUrl && !page.pdf) Object.assign(page,await capture(page.url,options),{via:page.via})
        articles = page.pdf?.length ? page.pdf : [
          await extractWithContent(page, {...content,findLinked:queue.find,onLinked:item=>{linked=item}}, get)
        ]
      } catch (error) {
        check(options)
        if (pages.length === 1) throw error
        omitted.push({url:page.url, what:"page", why:error instanceof Error ? error.message : "Could not read this page."})
        continue
      }
      for(let article of articles){
        check(options)
        if (article.missingLinkedArticle) omitted.push({
          url:article.missingLinkedArticle, what:"article", why:"The article wasn’t added. Open it and tap the bookmarklet there. Then make the book again.",
        })
        if (summary) article = await summarize(article, service(summary), options.signal)
        if (translation) article = await translate(article, translation, options.signal)
        chapters.push({article, page:queue.attach(page,linked)})
      }
    }
    chapters.sort(queue.compare)
    if (!chapters.length) throw failure("empty", "No readable pages were found.")
    options.onProgress?.(total - 1, total, "Making the book")
    check(options)
    const title = options.title?.trim() || (pages.length===1 && pages[0].pdf && pages[0].title) || (chapters.length === 1 ? chapters[0].article.title : "Reading list")
    const result = await makeBook(title, chapters, get, translation?.display === "replace" ? translation.language : undefined, {
      noImages:options.images === "none", imagePreset:options.images === "none" ? undefined : options.images ?? "balanced",
      grayscale:options.grayscale,
    })
    result.missingByChapter.forEach((count, i) => {
      if (count) omitted.push({url:chapters[i].page.url, what:"images", why:`${count} image(s) could not be saved.`})
    })
    check(options)
    options.onProgress?.(total, total, "Book ready")
    return {epub:new Uint8Array(result.bytes), omitted:omitted.map(item => ({...item, label:labels[item.what]}))}
  })
}

export async function printHtml(epub: Uint8Array, size: PdfPageSize = "letter", job: Job & {stylesheetUrl?: string} = {}) {
  return run(job, async () => {
    job.onProgress?.(0, 1, "Preparing print pages")
    const html = await renderPrintHtml(new Uint8Array(epub).buffer, size,
      job.stylesheetUrl === undefined ? undefined : source(job.stylesheetUrl).href)
    job.onProgress?.(1, 1, "Ready to print")
    return html
  })
}
