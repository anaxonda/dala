import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import test from "node:test"
import { JSDOM } from "jsdom"
import JSZip from "jszip"
import type { Article, Capture, Fetcher } from "./types.ts"
import { readerHtml } from "./vendor/bitextual.js"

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
  href: string
  children?: NavEntry[]
}

function readNavigation(list: Element): NavEntry[] {
  return Array.from(list.querySelectorAll(":scope > li"), item => {
    const anchor = item.querySelector(":scope > a")!
    const children = item.querySelector(":scope > ol")
    return {
      title: anchor.textContent ?? "",
      href: anchor.getAttribute("href")!,
      ...(children ? { children: readNavigation(children) } : {}),
    }
  })
}

function readNcx(container: Element): NavEntry[] {
  return Array.from(container.children).filter(node => node.localName === "navPoint").map(point => {
    const label = Array.from(point.children).find(node => node.localName === "navLabel")!
    const content = Array.from(point.children).find(node => node.localName === "content")!
    const children = readNcx(point)
    return {
      title: label.querySelector("text")?.textContent ?? "",
      href: content.getAttribute("src")!,
      ...(children.length ? { children } : {}),
    }
  })
}

function flatNavigation(nodes: NavEntry[]): NavEntry[] {
  return nodes.flatMap(node => [node, ...flatNavigation(node.children ?? [])])
}

function navigationTitles(nodes: NavEntry[]): unknown[] {
  return nodes.map(node => [node.title, navigationTitles(node.children ?? [])])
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
    const spineItems = Array.from(pkg.querySelectorAll("spine > itemref"), ref => {
      const item = manifest.find(candidate => candidate.id === ref.getAttribute("idref"))
      assert.ok(item, `Missing manifest entry for ${ref.getAttribute("idref")}`)
      return item
    })
    assert.equal(spineItems[0].getAttribute("properties"), "nav")
    const chapterFiles = spineItems.slice(1).map(item => item.getAttribute("href")!)
    const chapters = await Promise.all(chapterFiles.map(file => archive.file(file)!.async("string")))
    const images = manifest.filter(item => item.getAttribute("media-type")?.startsWith("image/"))
    const navigation = parse(await archive.file(spineItems[0].getAttribute("href")!)!.async("string"))
    const toc = readNavigation(navigation.querySelector("nav > ol")!)
    const ncxId = pkg.querySelector("spine")?.getAttribute("toc")
    const ncxItem = manifest.find(item => item.id === ncxId)
    assert.ok(ncxItem)
    assert.equal(ncxItem.getAttribute("media-type"), "application/x-dtbncx+xml")
    const ncxSource = await archive.file(ncxItem.getAttribute("href")!)!.async("string")
    const ncx = compare.parseFromString(ncxSource, "application/xml")
    assert.equal(ncx.querySelector("parsererror"), null)
    assert.equal(ncx.documentElement.namespaceURI, "http://www.daisy.org/z3986/2005/ncx/")
    assert.equal(ncx.querySelector('meta[name="dtb:uid"]')?.getAttribute("content"),
      pkg.getElementById(pkg.documentElement.getAttribute("unique-identifier")!)?.textContent)
    assert.deepEqual(readNcx(ncx.querySelector("navMap")!), toc)
    const tocEntries = flatNavigation(toc)
    assert.deepEqual(
      Array.from(ncx.getElementsByTagName("navPoint"), node => node.getAttribute("playOrder")),
      tocEntries.map((_, index) => String(index + 1)),
    )
    const expected = content(python.chapters.map(chapter => chapter.body_html), fixture.url)
    const actual = content(chapters, fixture.url)
    const matchingTokens = tokenOverlap(expected.tokens, actual.tokens)
    const matchingLinks = Array.from(expected.links).filter(link => actual.links.has(link))
    context.diagnostic(`${matchingTokens}/${expected.tokens.length} body tokens retained (${actual.tokens.length} TypeScript), ${matchingLinks.length}/${expected.links.size} Python links retained (${actual.links.size} TypeScript), ${chapters.length}/${python.chapters.length} spine entries, ${tocEntries.length}/${flatNavigation(python.navigation).length} TOC entries, ${images.length}/${python.images.length} images, creator ${metadata.creator ?? "(none)"}/${python.metadata.creator}, language ${metadata.language}/${python.metadata.language}`)

    assert.deepEqual(metadata, python.metadata)
    assert.deepEqual(chapters.map(chapter => parse(chapter).title), python.chapters.map(chapter => chapter.title))
    if (name === "substack") assert.equal(parse(chapters[0]).querySelectorAll("h1").length, 1)
    assert.deepEqual(navigationTitles(toc), navigationTitles(python.navigation))
    const spineTargets = new Set<string>()
    for (const { href } of tocEntries) {
      const [chapterFile, anchor] = href.split("#")
      const index = chapterFiles.indexOf(chapterFile)
      assert.ok(index >= 0, `TOC points to missing spine entry ${href}`)
      if (anchor) assert.ok(parse(chapters[index]).getElementById(anchor), `Missing TOC anchor ${href}`)
      else spineTargets.add(chapterFile)
    }
    assert.deepEqual(Array.from(spineTargets), chapterFiles)
    for (const [index, chapter] of chapters.entries()) {
      const xml = compare.parseFromString(chapter, "application/xml")
      assert.equal(xml.querySelector("parsererror"), null)
      assert.ok(!Array.from(parse(chapter).querySelectorAll("a"), link => link.textContent).includes("Source"))
      const expectedChapter = content([python.chapters[index].body_html], fixture.url)
      const actualChapter = content([chapter], fixture.url)
      assert.ok(tokenOverlap(expectedChapter.tokens, actualChapter.tokens) >= 0.95 * expectedChapter.tokens.length)
    }
    // the source is named once, at the top of the article
    assert.ok(Array.from(parse(chapters[0]).querySelectorAll(".post-meta a"), link => link.getAttribute("href")).includes(article.url))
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

test("bundles discussion chapters with their source and keeps image omissions scoped to the input page", async () => {
  const article: Article = {
    url: "https://example.org/article", title: "Notes", tocTitle: "Article",
    discussionLayout: "siblings", language: "en",
    html: '<p id="intro"><a href="#reply">See the reply</a></p>' +
      '<section class="comments"><h2>Discussion</h2><p id="reply">' +
      '<a href="#intro">Back to the article</a><img src="/missing.jpg" alt="A gauge"></p></section>',
  }
  const other: Article = {
    url: "https://example.org/other", title: "Deuxième article", language: "fr", html: "<p>En français</p>",
  }
  const { bytes, missing, missingByChapter } = await makeBook("Survey", [
    { article, page: { url: article.url } },
    { article: other, page: { url: other.url } },
  ])
  assert.equal(missing, 1)
  assert.deepEqual(missingByChapter, [1, 0])
  const zip = await JSZip.loadAsync(bytes)
  const load = async (file: string) => parse(await zip.file(file)!.async("string"))
  const nav = readNavigation((await load("nav.xhtml")).querySelector("nav > ol")!)
  assert.deepEqual(navigationTitles(nav), [["Notes", [["Discussion", []]]], ["Deuxième article", []]])
  const main = await load(nav[0].href)
  const discussion = await load(nav[0].children![0].href)
  assert.equal(main.querySelector("#intro > a")?.getAttribute("href"), nav[0].children![0].href + "#reply")
  assert.equal(discussion.querySelector("#reply > a")?.getAttribute("href"), nav[0].href + "#intro")
  assert.equal(main.querySelector(".post-meta a")?.getAttribute("href"), article.url)
  assert.equal(discussion.documentElement.lang, "en")
  assert.equal((await load(nav[1].href)).documentElement.lang, "fr")
  assert.match(discussion.body.textContent ?? "", /1 image was left out/)
  assert.doesNotMatch(main.body.textContent ?? "", /left out/)
  const pkg = compare.parseFromString(await zip.file("book.opf")!.async("string"), "application/xml")
  assert.equal(pkg.getElementsByTagName("dc:language")[0].textContent, "mul")
})

test("keeps the linked HN article and comments in separate chapters whether the publisher can be reached", async () => {
  const url = "https://news.ycombinator.com/item?id=50945257"
  const target = "https://publisher.example/memorisation"
  const page: Capture = {
    url,
    responses: {
      "https://hn.algolia.com/api/v1/items/50945257": JSON.stringify({
        title: "We Still Need to Memorise", author: "submitter", url: target, text: "Unrelated preview",
        children: [
          { id: 101, author: "fern", text: "Thread one", children: [
            { id: 102, text: "First reply", children: [{ id: 103, text: "Nested reply" }] },
            { id: 104, text: "Sibling reply" },
          ] },
          { id: 105, author: "reed", text: "Thread two" },
        ],
      }),
    },
  }
  for (const available of [true, false]) {
    const article = await extract(page, async source => {
      assert.equal(source, target)
      if (!available) throw new TypeError("Failed to fetch")
      return new Response(
        '<title>Publisher Title</title><meta name="author" content="Publisher Author">' +
        "<article><p>Publisher content is readable here.</p></article>",
      )
    })
    const { bytes } = await makeBook(article.title, [{ article, page }])
    const zip = await JSZip.loadAsync(bytes)
    const raw = async (file: string) => zip.file(file)!.async("string")
    const nav = readNavigation(parse(await raw("nav.xhtml")).querySelector("nav > ol")!)
    assert.deepEqual(navigationTitles(nav), [["Article", [["HN Comments", []]]]])
    const main = parse(await raw(nav[0].href))
    const discussion = parse(await raw(nav[0].children![0].href))
    assert.equal(main.querySelector("h1")?.textContent, available ? "Publisher Title" : article.title)
    assert.equal(discussion.querySelector("h1")?.textContent, "Comments")
    assert.deepEqual(Array.from(main.querySelectorAll(".post-meta a"), a => a.getAttribute("href")), [target, url])
    assert.match(main.querySelector(".post-meta")?.textContent ?? "", /Submitted by: submitter/)
    assert.match(main.querySelector(".dala-saved-meta")?.textContent ?? "", /Saved: \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/)
    assert.doesNotMatch(main.body.textContent ?? "", /Unrelated preview|Thread one/)
    if (available) {
      assert.match(main.body.textContent ?? "", /Publisher content is readable here/)
      assert.match(main.querySelector(".post-meta")?.textContent ?? "", /By: Publisher Author/)
    } else {
      assert.match(main.querySelector(".missing-article")?.textContent ?? "", /The article wasn’t added.*Open article.*tap the bookmarklet/s)
      assert.equal(main.querySelector(".missing-article a")?.getAttribute("href"), target)
    }
    assert.deepEqual(Array.from(discussion.querySelectorAll("#c_102 > .comment a"), a => a.textContent), ["↑", "→", "⏭"])
    assert.deepEqual(Array.from(discussion.querySelectorAll("#c_103 > .comment a"), a => a.getAttribute("href")), ["#c_102", "#c_101", "#c_105"])
    for (const anchor of discussion.querySelectorAll(".nav-btn[href]")) {
      assert.ok(discussion.getElementById(anchor.getAttribute("href")!.slice(1)))
    }
    const reader = parse(await readerHtml(bytes, { resizeImage: false }))
    const readerArrows = Array.from(reader.querySelectorAll("main a")).filter(link => /^[↑→⏮⏭]$/u.test(link.textContent ?? ""))
    assert.deepEqual(new Set(readerArrows.map(link => link.textContent)), new Set(["↑", "→", "⏮", "⏭"]))
    assert.ok(Array.from(reader.querySelectorAll('.pair.ld1 .lst')).some(block=>block.textContent === "Thread one"))
    assert.ok(Array.from(reader.querySelectorAll('.pair.ld2 .lst')).some(block=>block.textContent === "First reply"))
    assert.ok(Array.from(reader.querySelectorAll('.pair.ld3 .lst')).some(block=>block.textContent === "Nested reply"))
    for (const arrow of readerArrows) {
      const href = arrow.getAttribute("href")
      assert.ok(href?.startsWith("#") && reader.getElementById(href.slice(1)), "Reader thread navigation has a valid target")
    }
    const metadata = compare.parseFromString(await raw("book.opf"), "application/xml")
    assert.deepEqual(Array.from(metadata.getElementsByTagName("dc:source"), source => source.textContent), [url, target])
    assert.ok(Number.isFinite(Date.parse(metadata.getElementsByTagName("dc:date")[0].textContent!)))
  }
})

test("preserves EPUB popup translation roles and renders translation layout styles", async () => {
  const article: Article = {
    url: "https://example.org/article", title: "Notes",
    html: '<table class="dala-translation-pair"><tr><td>Hello</td><td class="dala-translation">Hallo</td></tr></table>' +
      '<p>Welcome <a href="#note" epub:type="noteref" role="doc-noteref">[1]</a></p>' +
      '<aside id="note" epub:type="footnote" role="doc-footnote">Willkommen</aside>',
  }
  const { bytes } = await makeBook("Notes", [{ article, page: { url: article.url } }])
  const zip = await JSZip.loadAsync(bytes)
  const doc = compare.parseFromString(await zip.file("c0.xhtml")!.async("string"), "application/xhtml+xml")
  const namespace = "http://www.idpf.org/2007/ops"
  assert.equal(doc.querySelector("a[role='doc-noteref']")?.getAttributeNS(namespace, "type"), "noteref")
  assert.equal(doc.querySelector("aside[role='doc-footnote']")?.getAttributeNS(namespace, "type"), "footnote")
  assert.match(doc.querySelector("style")?.textContent ?? "", /\.dala-translation-pair td\{width:50%;vertical-align:top/)
  const reader = parse(await readerHtml(bytes, { resizeImage: false }))
  const footnote = reader.querySelector("a.fnref")?.getAttribute("href")
  assert.match(footnote ? reader.getElementById(footnote.slice(1))?.textContent ?? "" : "", /Willkommen/)
})

test("ordinary chapters include the publisher, author, publication day and save time", async () => {
  const page = {
    url: "https://example.org/news",
    html: `<title>Sunday paper</title><meta property="og:site_name" content="Arts &amp; Ideas">
      <meta name="author" content="Jo Reader">
      <meta property="article:published_time" content="2021-06-12T10:11:12Z">
      <article><p>These are the stories in the Sunday edition.</p></article>`,
  }
  const article = await extract(page)
  const {bytes} = await makeBook(article.title, [{article, page}])
  const zip = await JSZip.loadAsync(bytes)
  const header = parse(await zip.file("c0.xhtml")!.async("string")).querySelector(".post-meta")!
  assert.equal(header.querySelector("a")?.getAttribute("href"), page.url)
  assert.match(header.textContent!, /Arts & Ideas/)
  assert.match(header.textContent!, /Author: Jo Reader \| Date: 2021-06-12/)
  assert.match(header.textContent!, /Saved: .* UTC/)
})
