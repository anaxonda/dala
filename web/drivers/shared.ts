import type { Article, Capture, Fetcher } from "../types.ts"

export type Extracted = Omit<Article, "url">
export type LinkedArticle = (url: string) => Promise<Article | undefined>

export function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html")
}

export function parseJson<T>(body: string | undefined): T | undefined {
  if (!body) return
  try {
    return JSON.parse(body) ?? undefined
  } catch {
    return
  }
}

export function webUrl(value: string | undefined | null, base: string): URL | undefined {
  if (!value?.trim()) return
  try {
    const url = new URL(value, base)
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    return
  }
}

export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!)

export function decodeEntities(value: string): string {
  return parseHtml(`<textarea>${value.replace(/</g, "&lt;")}</textarea>`)
    .querySelector("textarea")!.value
}

export function meta(doc: Document | undefined, name: string): string | undefined {
  return doc?.querySelector(`meta[property="${name}"], meta[name="${name}"]`)
    ?.getAttribute("content")?.trim() || undefined
}

export function plainText(node: Element | null | undefined): string {
  return node?.textContent?.replace(/\s+/g, " ").trim() || ""
}

export function articleTitle(doc: Document | undefined): string | undefined {
  return meta(doc, "og:title") || plainText(doc?.querySelector("h1")) || doc?.title.trim()
}

export function capturedResponses(capture: Capture, matches: (url: URL) => boolean): string[] {
  return Object.entries(capture.responses ?? {}).flatMap(([key, body]) => {
    const url = webUrl(key, capture.url)
    return url && matches(url) ? [body] : []
  })
}

export async function readResponse(
  capture: Capture, url: string, fetcher?: Fetcher,
): Promise<string | undefined> {
  if (Object.hasOwn(capture.responses ?? {}, url)) return capture.responses![url]
  if (!fetcher) return
  try {
    const response = await fetcher(url)
    if (response.ok) return await response.text()
  } catch {
    return
  }
}

export async function readJson<T>(
  capture: Capture, url: string, fetcher?: Fetcher, matches?: (url: URL) => boolean,
): Promise<T | undefined> {
  if (matches) {
    for (const body of capturedResponses(capture, matches)) {
      const parsed = parseJson<T>(body)
      if (parsed !== undefined) return parsed
    }
  }
  return parseJson<T>(await readResponse(capture, url, fetcher))
}

export interface Comment {
  author?: string
  html?: string
  replies?: Comment[]
}

export function commentsHtml(comments: Comment[], heading = "Comments"): string {
  function render(items: Comment[], depth: number): string {
    if (!items.length || depth >= 40) return ""
    const body = items.map(({ author, html, replies }) => {
      const children = replies ? render(replies, depth + 1) : ""
      if (!html) return children ? `<li>${children}</li>` : ""
      return `<li><div class="comment"><p><strong>${escapeHtml(author || "Anonymous")}</strong></p>${html}</div>${children}</li>`
    }).join("")
    return body ? `<ol>${body}</ol>` : ""
  }
  const body = render(comments, 0)
  return body ? `<section class="comments"><h2>${escapeHtml(heading)}</h2>${body}</section>` : ""
}
