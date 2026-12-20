import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import test from "node:test"
import { JSDOM } from "jsdom"
import JSZip from "jszip"
import type { Capture, Fetcher } from "./types.ts"

const { window } = new JSDOM("")
Object.assign(globalThis, {
  window,
  DOMParser: window.DOMParser,
  XMLSerializer: window.XMLSerializer,
})
const { extract } = await import("./extract.ts")
const { makeBook } = await import("./epub.ts")

interface Fixture {
  url: string
  html?: string
  responses?: Record<string, { file: string; content_type: string; status?: number }>
}
interface Golden {
  metadata: { title: string; creator: string; language: string }
  chapters: { title: string; body_html: string }[]
  navigation: NavEntry[]
  images: { media_type: string; width: number; height: number }[]
}
interface NavEntry {
  title: string
  children?: NavEntry[]
}

function countNavigation(nodes: NavEntry[]): number {
  return nodes.reduce((count, node) => count + 1 + countNavigation(node.children ?? []), 0)
}

const fixtures = new URL("../tests/fixtures/golden/", import.meta.url)
const compare = new DOMParser()
function parse(html: string): Document {
  return compare.parseFromString(html, "text/html")
}

function content(html: string[], url: string) {
  const text: string[] = []
  const links = new Set<string>()
  for (const chapter of html) {
    const { body } = parse(chapter)
    for (const node of body.querySelectorAll(
      "h1, .comments > h2, h2[id^='page_'], .post-meta, .nav-bar, .comment-header, .forum-post-header, .page-label, time, script, style",
    )) node.remove()
    for (const label of body.querySelectorAll(".comment > p:first-child, .forum-post > p:first-child")) label.remove()
    for (const p of body.querySelectorAll("p")) {
      if (p.textContent?.trim() === "Source") p.remove()
    }
    for (const link of body.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href")
      if (!href || href.startsWith("#")) continue
      const target = new URL(href, url)
      if (target.href !== url) links.add(target.href)
    }
    text.push(body.textContent ?? "")
  }
  const tokens = text.join(" ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return { tokens, links }
}

function tokenOverlap(expected: string[], actual: string[]): number {
  const counts = new Map<string, number>()
  for (const token of actual) counts.set(token, (counts.get(token) ?? 0) + 1)
  let common = 0
  for (const token of expected) {
    const count = counts.get(token) ?? 0
    if (!count) continue
    common++
    counts.set(token, count - 1)
  }
  return common
}

const fixtureNames = (await readdir(fixtures, { withFileTypes: true }))
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort()

for (const name of fixtureNames) {
  test(`${name}: compares TypeScript EPUB with the recorded Python output`, async context => {
    const dir = new URL(`${name}/`, fixtures)
    const load = (file: string) => readFile(new URL(file, dir), "utf8")
    const fixture = JSON.parse(await load("case.json")) as Fixture
    const python = JSON.parse(await load("expected.json")) as Golden
    const captured = Object.entries(fixture.responses ?? {})
    const responses = await Promise.all(captured
      .filter(([, item]) => /\b(?:html|json)\b/i.test(item.content_type) && (item.status ?? 200) < 400)
      .map(async ([url, item]) => [url, await load(item.file)]))
    const page: Capture = {
      url: fixture.url,
      html: fixture.html ? await load(fixture.html) : undefined,
      responses: Object.fromEntries(responses),
    }
    const fetcher: Fetcher = async url => {
      const item = fixture.responses?.[url]
      if (!item) throw new Error(`No saved response for ${url}`)
      const bytes = new Uint8Array(await readFile(new URL(item.file, dir)))
      return new Response(bytes, {
        status: item.status ?? 200,
        headers: { "Content-Type": item.content_type },
      })
    }
    const article = await extract(page, fetcher)
    const { bytes, missing } = await makeBook(article.title, [{ article, page }], fetcher)
    const archive = await JSZip.loadAsync(bytes)
    const pkg = compare.parseFromString(await archive.file("book.opf")!.async("string"), "application/xml")
    const metadata = {
      title: pkg.getElementsByTagName("dc:title")[0]?.textContent,
      creator: pkg.getElementsByTagName("dc:creator")[0]?.textContent,
      language: pkg.getElementsByTagName("dc:language")[0]?.textContent,
    }

    const manifest = Array.from(pkg.querySelectorAll("manifest > item"))
    const chapters = await Promise.all(Array.from(pkg.querySelectorAll("spine > itemref"), ref => {
      const item = manifest.find(candidate => candidate.id === ref.getAttribute("idref"))
      return archive.file(item!.getAttribute("href")!)!.async("string")
    }))
    const images = manifest.filter(item => item.getAttribute("media-type")?.startsWith("image/"))
    const navigation = parse(await archive.file("nav.xhtml")!.async("string"))
    const tocEntries = navigation.querySelectorAll("nav li > a").length
    const expected = content(python.chapters.map(chapter => chapter.body_html), fixture.url)
    const actual = content(chapters, fixture.url)
    const matchingTokens = tokenOverlap(expected.tokens, actual.tokens)
    const matchingLinks = Array.from(expected.links).filter(link => actual.links.has(link))
    context.diagnostic(`${matchingTokens}/${expected.tokens.length} body tokens retained (${actual.tokens.length} TypeScript), ${matchingLinks.length}/${expected.links.size} Python links retained (${actual.links.size} TypeScript), ${chapters.length}/${python.chapters.length} spine entries, ${tocEntries}/${countNavigation(python.navigation)} TOC entries, ${images.length}/${python.images.length} images, creator ${metadata.creator ?? "(none)"}/${python.metadata.creator}, language ${metadata.language}/${python.metadata.language}`)

    assert.equal(metadata.title, python.metadata.title)
    if (name !== "forum") assert.equal(metadata.creator, python.metadata.creator)
    assert.equal(chapters.length, 1)
    assert.equal(tocEntries, 1)
    assert.equal(images.length, python.images.length)
    assert.equal(missing, 0)
    for (const [index, item] of images.entries()) {
      assert.ok((await archive.file(item.getAttribute("href")!)!.async("uint8array")).length)
      assert.equal(item.getAttribute("media-type"), python.images[index].media_type)
    }
    assert.deepEqual(matchingLinks, Array.from(expected.links))
    assert.ok(matchingTokens >= 0.95 * expected.tokens.length)
    assert.ok(matchingTokens >= 0.95 * actual.tokens.length)
  })
}
