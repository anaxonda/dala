import { meta, parseHtml, parseJson, webUrl } from "./drivers/shared.ts"
import { isRedditHost } from "./drivers/reddit.ts"
import type { Capture } from "./types.ts"

// Keep identity-bearing parameters such as ?id= and ?p=. Scheme changes,
// fragments and click tracking should not split a reading group.
function key(value: string) {
  const url = webUrl(value, value)
  if (!url) return
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ref|ref_src|ref_url|source|share|share_id|_hsenc|_hsmi)$/i.test(name))
      url.searchParams.delete(name)
  }
  url.searchParams.sort()
  return url.host + url.pathname.replace(/\/+$/, "") + url.search
}

function thread(page: Capture) {
  const url = new URL(page.url)
  return (url.hostname === "news.ycombinator.com" && /^\/item\/?$/.test(url.pathname)) ||
    (isRedditHost(url.hostname) && (url.hostname === "redd.it" || url.pathname.includes("/comments/")))
}

function aliases(page: Capture) {
  const base = page.finalUrl || page.url
  const html = page.html ?? page.responses?.[base] ?? page.responses?.[page.url]
  if (!html) return []
  const doc = parseHtml(html)
  return [doc.querySelector('link[rel~="canonical"]')?.getAttribute("href"), meta(doc,"og:url")]
    .map(raw => webUrl(raw, base)?.href)
}

export function storyTarget(page: Capture) {
  const url = new URL(page.url)
  if (!thread(page)) return
  if (isRedditHost(url.hostname)) {
    const post = page.html && parseHtml(page.html).querySelector("shreddit-post,.sitetable > .thing.link")
    if (!post || post.querySelector('[slot="text-body"], .usertext-body .md')) return
    const target = webUrl(post.getAttribute("content-href") || post.getAttribute("data-url") ||
      post.querySelector("a.title")?.getAttribute("href"),page.url)
    if (target && !isRedditHost(target.hostname) && !/(^|\.)redd\.it$/.test(target.hostname) &&
      !/\.(png|jpe?g|gif|webp|mp4)$/i.test(target.pathname)) return target.href
    return
  }
  const id = url.searchParams.get("id")
  const story = parseJson<{url?:string}>(page.responses?.["https://hn.algolia.com/api/v1/items/"+id])
    ?? parseJson<{url?:string}>(page.responses?.["https://hacker-news.firebaseio.com/v0/item/"+id+".json"])
  const link = story?.url || (page.html && parseHtml(page.html).querySelector(".titleline > a")?.getAttribute("href"))
  const target = webUrl(link, page.url)
  if (target?.hostname !== url.hostname) return target?.href
}

export function linkedQueue<T extends Capture>(pages: T[]) {
  const threads = pages.filter(thread)
  const others = pages.filter(page => !thread(page))
  const direct = new Map<string,T>()
  const indirect = new Map<string,T>()
  let indexed = false
  for (const page of others) {
    if (!page.html && !page.responses) continue
    for (const value of [page.url, page.finalUrl]) {
      const id = value && key(value)
      if (id) direct.set(id,page)
    }
  }
  function find(url: string) {
    const id = key(url)
    if (!id) return
    if (direct.has(id)) return direct.get(id)
    if (!indexed) {
      for (const page of new Set(direct.values())) {
        for (const value of aliases(page)) {
          const alias = value && key(value)
          if (alias) indirect.set(alias,page)
        }
      }
      indexed = true
    }
    return indirect.get(id)
  }
  const used = new Set<Capture>()
  const order = new Map(pages.map((page,index) => [page.url,index]))
  return {
    find, used, work: [...threads,...others],
    compare: (a:{page:Capture},b:{page:Capture}) => order.get(a.page.url)! - order.get(b.page.url)!,
    attach(page:T, linked?:Capture):T {
      if (!linked) return page
      used.add(linked)
      return {...page, images:{...page.images,...linked.images}}
    },
  }
}

export function linkedStatus(page: Capture, captures: Capture[]) {
  if (page.via === "extension") return
  const url = storyTarget(page)
  if (!url) return
  const ready = !!linkedQueue(captures).find(url)
  return {url, ready, label: ready ? "Article ✓" : "Open article",
    hint: ready ? undefined : "The article is on "+new URL(url).hostname+". Tap Open article, then tap the bookmarklet there."}
}
