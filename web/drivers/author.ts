import { decodeEntities, meta, parseJson, plainText } from "./shared.ts"

type SchemaNode = Record<string, unknown>

function schemaNodes(value: unknown, depth = 0): SchemaNode[] {
  if (depth >= 8) return []
  if (Array.isArray(value)) return value.flatMap(node => schemaNodes(node, depth + 1))
  if (!value || typeof value !== "object") return []
  const node = value as SchemaNode
  return [node, ...schemaNodes(node["@graph"], depth + 1)]
}

export function readableAuthor(value: unknown): string | undefined {
  if (typeof value !== "string") return
  const text = (value.includes("&") ? decodeEntities(value) : value)
    .trim().replace(/\s+/g, " ").replace(/^(?:written by|by)\s+/i, "")
  if (!text || /https?:\/\/|^(?:@|\/)/i.test(text)) return
  return text
}

function schemaTypes(node: SchemaNode): string[] {
  const value = node["@type"]
  return (Array.isArray(value) ? value : [value]).flatMap(type =>
    typeof type === "string" ? [type.split(/[\/#]/).at(-1)!] : [])
}

export function publicationDetails(document: Document | undefined) {
  const result: { publicationDate?: string; siteName?: string } = {}
  if (!document) return result
  let published = meta(document, "article:published_time") ?? meta(document, "datePublished") ?? meta(document, "date")
  result.siteName = meta(document, "og:site_name")
  if (!published || !result.siteName) {
    for (const script of document.querySelectorAll("script[type='application/ld+json' i]")) {
      for (const node of schemaNodes(parseJson(script.textContent ?? undefined))) {
        if (!schemaTypes(node).some(type => /(?:Article|BlogPosting|Report)$/.test(type))) continue
        if (typeof node.datePublished === "string") published ??= node.datePublished
        const publisher = node.publisher as SchemaNode | undefined
        if (typeof publisher?.name === "string") result.siteName ??= publisher.name
      }
    }
  }
  published ??= document.querySelector("time[itemprop=datePublished], article header time[datetime]")?.getAttribute("datetime") ?? undefined
  result.publicationDate = published?.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T ])/i)?.[1]
  return result
}

function schemaAuthor(document: Document): { article?: string; page?: string } {
  const nodes = Array.from(document.querySelectorAll("script[type='application/ld+json' i]"))
    .flatMap(script => schemaNodes(parseJson(script.textContent ?? undefined)))
  const names = new Map<string, string>()
  for (const node of nodes) {
    const id = node["@id"]
    const name = readableAuthor(node.name)
    if (typeof id === "string" && name) names.set(id, name)
  }
  function authors(value: unknown, depth = 0): string[] {
    if (depth >= 8) return []
    if (Array.isArray(value)) return value.flatMap(entry => authors(entry, depth + 1))
    if (value && typeof value === "object") {
      const person = value as SchemaNode
      const id = person["@id"]
      const name = readableAuthor(person.name) ?? (typeof id === "string" ? names.get(id) : undefined)
      return name ? [name] : []
    }
    const name = readableAuthor(value)
    return name ? [name] : []
  }
  let article: string | undefined
  let page: string | undefined
  for (const node of nodes) {
    if (!node.author) continue
    const byline = [...new Set(authors(node.author))].join("; ")
    if (!byline) continue
    const types = schemaTypes(node)
    if (types.some(type => /(?:Article|BlogPosting|Report)$/.test(type))) article ??= byline
    if (types.includes("WebPage")) page ??= byline
  }
  return { article, page }
}

export function editorialAuthor(document: Document): string | undefined {
  const schema = schemaAuthor(document)
  if (schema.article) return schema.article
  for (const key of ["author", "parsely-author", "article:author"]) {
    const name = readableAuthor(meta(document, key))
    if (name) return name
  }
  for (const index of [1, 2]) {
    if (!/^(?:author|written by|by)$/i.test(meta(document, `twitter:label${index}`) ?? "")) continue
    const name = readableAuthor(meta(document, `twitter:data${index}`))
    if (name) return name
  }
  if (schema.page) return schema.page
  const byline = document.querySelector("article .byline__author, main .byline__author, article header a[href^='/author/'] bdi")
  return readableAuthor(plainText(byline))
}

export function personalSiteName(document: Document): string | undefined {
  const heading = document.querySelector("h1 > a.website-title[href='/'], h1 > a.site-title[href='/']")
  const name = plainText(heading)
  const parts = /^(\p{L})[\p{L}\p{M}'’-]+ ([\p{L}\p{M}'’-]+)$/u.exec(name)
  if (parts && document.title.trim().toLowerCase() === (parts[1] + parts[2]).toLowerCase()) return name
}
