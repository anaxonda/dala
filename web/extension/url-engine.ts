import { isRedditHost } from "../drivers/reddit.ts"
import { parseJson, webUrl } from "../drivers/shared.ts"
import { prepareMedia } from "../media.ts"
import type { Capture, Fetcher } from "../types.ts"
import { verificationPending } from "../verification.ts"
import { createWorkerDom } from "../worker-dom.ts"
import { serializeWorkerHtml } from "../worker-sanitize.ts"

const htmlLimit = 3_000_000
const imageLimit = 4_000_000
const captureLimit = 18_000_000
const blockedTitle = /^(?:attention required|access denied|forbidden|request blocked|sorry, you have been blocked)\b/i
const loginPath = /(?:^|\/)(?:log-?in|sign-?in|oauth2?|sso)(?:\/|$)/i
const imageMime = /^image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml)$/i
const dropped = "script,style,form,input,textarea,select,iframe,frame,object,embed,svg,template,nav,[role=navigation],[hidden]"
const markupAttributes = new Set(("alt author cite class content-href data-author data-dala-image-fallback data-template " +
  "data-time data-url datetime height href id indent itemprop itemscope itemtype lang parentid post-title poster " +
  "preview rel role slot src thingid title width colspan rowspan scope dir start").split(" "))
const bylineMetadata = new Set(("author article:author article:published_time dc.date dc.creator description generator " +
  "og:description og:image og:site_name og:title og:type og:url parsely-author parsely-pub-date " +
  "substack:post_id twitter:image twitter:image:src twitter:title comment_count").split(" "))

function fail(code: string): never {
  throw new Error(code)
}

function discard(response: Response) {
  void response.body?.cancel().catch(() => {})
}

async function bytes(response: Response, limit: number, signal: AbortSignal) {
  if (!response.body || Number(response.headers.get("content-length")) > limit) {
    discard(response)
    return fail("unsupported")
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) return fail("unsupported")
      chunks.push(value)
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
  const buffer = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.length
  }
  return buffer
}

function base64(data: Uint8Array) {
  let binary = ""
  for (let offset = 0; offset < data.length; offset += 8192) {
    binary += String.fromCharCode(...data.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}

type JsonObject = Record<string, unknown>

function object(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {}
}

function strings(value: JsonObject, keys: string[]) {
  return Object.fromEntries(keys.flatMap(key => typeof value[key] === "string" ? [[key, value[key]]] : []))
}

export async function captureUrl(address: string, signal: AbortSignal, read: Fetcher): Promise<Capture> {
  const source = webUrl(address, address) ?? fail("unsupported")
  // A private parser never creates live browsing contexts or fetches subresources.
  const { DOMParser } = createWorkerDom()
  const parser = new DOMParser()
  const parse = (html: string) => parser.parseFromString(html, "text/html")
  const responses: Record<string, string> = {}
  const images: Record<string, string> = {}
  const pictures = new Map<string, string | undefined>()
  let remaining = captureLimit

  async function request(url: URL) {
    signal.throwIfAborted()
    try {
      const response = await read(url.href)
      signal.throwIfAborted()
      if (!response.ok) {
        discard(response)
        if ([401, 407].includes(response.status)) return fail("login")
        if ([404, 410].includes(response.status)) return fail("gone")
        if ([408, 504].includes(response.status)) return fail("timeout")
        if ([403, 429, 503].includes(response.status)) return fail("blocked")
        return fail("unsupported")
      }
      return response
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof Error && error.name === "TimeoutError") return fail("timeout")
      throw error
    }
  }

  async function body(response: Response) {
    return new TextDecoder().decode(await bytes(response, htmlLimit, signal))
  }

  function save(value: string, key = "") {
    const size = new TextEncoder().encode(JSON.stringify([key, value])).length
    if (size > remaining) return false
    remaining -= size
    return true
  }

  function markImage(raw: string | null, fallback: string | null = null) {
    if (!raw) return
    const absolute = webUrl(raw, source.href)
    if (!absolute) return
    if (!pictures.get(absolute.href)) pictures.set(absolute.href, webUrl(fallback, absolute.href)?.href)
  }

  function clean(doc: Document, url: URL) {
    // Keep only article metadata and reading markup. Remove active and hidden
    // content before searching for resources, so controls and scripts cannot add reads.
    for (const node of doc.querySelectorAll(dropped)) node.remove()
    prepareMedia(doc.body, url.href)
    for (const node of doc.querySelectorAll("noscript,base")) node.remove()
    for (const node of doc.querySelectorAll("meta,link")) {
      if (!doc.head.contains(node)) {
        node.remove()
        continue
      }
      if (node.matches("meta")) {
        const name = node.getAttribute("property") ?? node.getAttribute("name")
        if (name && bylineMetadata.has(name.toLowerCase())) {
          for (const attr of Array.from(node.attributes)) {
            if (!["property", "name", "content"].includes(attr.name)) node.removeAttribute(attr.name)
          }
          continue
        }
      } else if (node.matches('link[rel~="canonical"][href]')) {
        const canonical = webUrl(node.getAttribute("href"), url.href)
        if (canonical) {
          for (const attr of Array.from(node.attributes)) node.removeAttribute(attr.name)
          node.setAttribute("rel", "canonical")
          node.setAttribute("href", canonical.href)
          continue
        }
      }
      node.remove()
    }
    for (const node of doc.querySelectorAll("*")) {
      if (node.matches("meta,link")) continue
      for (const attr of Array.from(node.attributes)) {
        if (!markupAttributes.has(attr.name) && !["aria-label", "aria-hidden"].includes(attr.name)) {
          node.removeAttribute(attr.name)
        }
      }
      for (const name of ["href", "content-href", "data-url", "poster", "preview", "cite"]) {
        const raw = node.getAttribute(name)
        if (!raw || (name === "href" && /^(?:#|mailto:|tel:)/i.test(raw))) continue
        const target = webUrl(raw, url.href)
        if (target) node.setAttribute(name, target.href)
        else node.removeAttribute(name)
      }
      if (node.matches("img[src]")) markImage(node.getAttribute("src"), node.getAttribute("data-dala-image-fallback"))
    }
    const cover = doc.head.querySelector('meta[property="og:image"]')?.getAttribute("content")
    if (cover) markImage(webUrl(cover, url.href)?.href ?? null)
  }

  async function page(url: URL) {
    const response = await request(url)
    const final = response.url ? webUrl(response.url, url.href) : url
    if (!final) {
      discard(response)
      return fail("unsupported")
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    if (type && !["text/html", "application/xhtml+xml", "text/plain"].includes(type)) {
      discard(response)
      return fail("unsupported")
    }
    const html = await body(response)
    if (!/<(?:!doctype\s+html|[a-z][\w:-]*[\s/>])/i.test(html) || !html.trim()) return fail("unsupported")
    const doc = parse(html)
    if (verificationPending(false, doc) || blockedTitle.test(doc.title.trim())) return fail("blocked")
    if (loginPath.test(final.pathname) || (doc.querySelector('input[type="password"]') &&
        !doc.querySelector('article p, [itemprop="articleBody"] p') &&
        /\b(?:sign in|log in|login)\b/i.test(doc.title))) return fail("login")
    clean(doc, final)
    return { doc, final }
  }

  async function optional<T>(get: () => Promise<T>) {
    try { return await get() }
    catch { signal.throwIfAborted() }
  }

  function threadBody(html: string, url: URL) {
    const doc = parse(html)
    clean(doc, url)
    return Array.from(doc.body.childNodes, serializeWorkerHtml).join("")
  }

  async function hn(url: URL, doc: Document) {
    const id = url.searchParams.get("id")
    const visible = doc.querySelector(".titleline > a")?.getAttribute("href")
    if (visible || !id || !/^\d+$/.test(id)) return visible
    const api = new URL("https://hn.algolia.com/api/v1/items/" + id)
    const result = await optional(async () => parseJson(await body(await request(api))))
    function item(value: unknown, depth = 0): JsonObject {
      const input = object(value)
      return {
        ...strings(input, ["title", "author", "url"]),
        id: Number.isSafeInteger(input.id) ? input.id : undefined,
        created_at_i: Number.isSafeInteger(input.created_at_i) ? input.created_at_i : undefined,
        text: typeof input.text === "string" ? threadBody(input.text, url) : undefined,
        children: depth < 40 && Array.isArray(input.children) ? input.children.map(child => item(child, depth + 1)) : [],
      }
    }
    if (!object(result).title) return
    const story = item(result)
    const json = JSON.stringify(story)
    if (save(json, api.href)) responses[api.href] = json
    return typeof story.url === "string" ? story.url : undefined
  }

  async function reddit(url: URL, doc: Document) {
    const post = doc.querySelector("shreddit-post, .sitetable > .thing.link")
    const visible = post && !post.querySelector('[slot="text-body"], .usertext-body .md') ?
      post.getAttribute("content-href") || post.getAttribute("data-url") || post.querySelector("a.title")?.getAttribute("href") : undefined
    const api = new URL(url.href)
    api.hash = ""
    api.pathname = api.pathname.replace(/\/$/, "").replace(/^\/gallery\//, "/comments/").replace(/\.json$/, "")
    if (api.hostname === "redd.it" && /^\/[^/]+$/.test(api.pathname)) {
      api.hostname = "www.reddit.com"
      api.pathname = "/comments" + api.pathname
    }
    if (!/\/comments\/[^/]+/.test(api.pathname)) return visible
    api.pathname += ".json"
    api.search = "?raw_json=1"
    const result = await optional(async () => parseJson(await body(await request(api))))
    if (!Array.isArray(result)) return visible

    function listing(value: unknown, kind: string, project: (item: JsonObject) => JsonObject) {
      const children = object(object(value).data).children
      return {data:{children:Array.isArray(children) ? children.flatMap(child => {
        const entry = object(child)
        return entry.kind === kind ? [{kind, data:project(object(entry.data))}] : []
      }) : []}}
    }
    function postFields(input: JsonObject, depth = 0): JsonObject {
      const fields = strings(input, ["title", "author", "url", "video_url", "selftext", "preview_image"])
      const preview = object(input.preview).images
      const cover = Array.isArray(preview) ? object(object(preview[0]).source).url : undefined
      if (!fields.preview_image && typeof cover === "string") fields.preview_image = cover
      if (typeof fields.preview_image === "string") markImage(fields.preview_image.replaceAll("&amp;", "&"))
      const parent = depth === 0 && Array.isArray(input.crosspost_parent_list) && input.crosspost_parent_list[0]
      return {
        ...fields,
        media: {reddit_video: strings(object(object(input.media).reddit_video), ["fallback_url"])},
        selftext_html: typeof input.selftext_html === "string"
          ? threadBody(decodeMarkup(input.selftext_html), url) : undefined,
        crosspost_parent_list: parent ? [postFields(object(parent), depth + 1)] : undefined,
      }
    }
    function decodeMarkup(value: string) {
      return /^\s*</.test(value) ? value : parse("<div>" + value + "</div>").body.textContent ?? ""
    }
    function comments(value: unknown, depth = 0): ReturnType<typeof listing> {
      return listing(value, "t1", input => ({
        ...strings(input, ["author", "body"]),
        body_html: typeof input.body_html === "string" ? threadBody(decodeMarkup(input.body_html), url) : undefined,
        replies: depth < 39 ? comments(input.replies, depth + 1) : undefined,
      }))
    }
    const posts = listing(result[0], "t3", postFields)
    const entry = posts.data.children[0]?.data
    if (!entry?.title) return visible
    const json = JSON.stringify([posts, comments(result[1])])
    if (!save(json, api.href)) return visible
    responses[api.href] = json
    const story = Array.isArray(entry.crosspost_parent_list) ? entry.crosspost_parent_list[0] : entry
    if (!story.selftext && !story.selftext_html && typeof story.url === "string") {
      const target = webUrl(story.url, url.href)
      if (target && /\.(?:png|jpe?g|gif|webp)$/i.test(target.pathname)) markImage(target.href)
      return story.url
    }
  }

  async function hnComments(first: Awaited<ReturnType<typeof page>>) {
    const seen = new Set([first.final.href])
    let current = first
    for (let count = 0; count < 10; count++) {
      const next = webUrl(current.doc.querySelector("a.morelink[href]")?.getAttribute("href"), current.final.href)
      if (!next || next.origin !== first.final.origin || next.pathname !== first.final.pathname ||
          next.searchParams.get("id") !== first.final.searchParams.get("id") || seen.has(next.href)) break
      seen.add(next.href)
      const follow = await optional(() => page(next))
      if (!follow || follow.final.href !== next.href) break
      const html = serializeWorkerHtml(follow.doc.documentElement)
      if (!save(html, next.href)) break
      responses[next.href] = html
      current = follow
    }
  }

  const first = await page(source)
  const html = serializeWorkerHtml(first.doc.documentElement)
  if (!save(html)) return fail("unsupported")
  let story: string | null | undefined
  if (first.final.hostname === "news.ycombinator.com" && /^\/item\/?$/.test(first.final.pathname)) {
    story = await hn(first.final, first.doc)
    await hnComments(first)
  } else if (isRedditHost(first.final.hostname)) {
    story = await reddit(first.final, first.doc)
  }
  const linked = webUrl(story, first.final.href)
  if (linked && linked.hostname !== first.final.hostname && !isRedditHost(linked.hostname) &&
      !/\.(?:png|jpe?g|gif|webp|avif|svg|mp4)$/i.test(linked.pathname)) {
    const article = await optional(() => page(linked))
    if (article) {
      const markup = serializeWorkerHtml(article.doc.documentElement)
      if (save(markup, linked.href)) responses[linked.href] = markup
    }
  }
  const fetched = new Map<string, string | undefined>()
  let missing = 0
  for (const [address, fallback] of pictures) {
    if (remaining < 128 || fetched.size >= 100) {
      missing++
      continue
    }
    async function image(address: string) {
      if (!fetched.has(address)) {
        fetched.set(address, await optional(async () => {
          const response = await request(new URL(address))
          const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
          if (!type || !imageMime.test(type)) {
            discard(response)
            return
          }
          const data = await bytes(response, Math.min(imageLimit, Math.floor(remaining * 0.75)), signal)
          if (data.length) return "data:" + type + ";base64," + base64(data)
        }))
      }
      return fetched.get(address)
    }
    const data = await image(address) || (fallback ? await image(fallback) : undefined)
    if (data && save(data, address)) images[address] = data
    else missing++
  }
  signal.throwIfAborted()
  return {url:source.href, finalUrl:first.final.href, via:"extension", html, responses, images, missing}
}
