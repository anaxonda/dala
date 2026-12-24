import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import JSZip from "jszip"
import { makeBook } from "./epub.ts"
import { extract } from "./extract.ts"
import type { Capture } from "./types.ts"

const url = "https://letters.example.org/p/post"
const { window } = new JSDOM("", { url })
Object.assign(globalThis, { window, DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer })

const header = `<div class="post-header"><h1 class="post-title">A field report</h1>
  <p class="subtitle">Notes from the river</p>
  <div class="byline-wrapper"><a href="https://substack.com/@writer">
    <picture><source type="image/png" srcset="/author.png 1x, /author-2x.png 2x">
    <img src="/author.png" alt="The Writer's avatar" width="36" height="36"></picture></a>
    <a href="https://substack.com/@writer">The Writer</a><time>Jan 10, 2023</time>
  </div>
</div>`

test("packages the byline and engagement portraits in their respective locations", async () => {
  const html = `<meta name="substack:post_id" content="42"><article>${header}
    <div class="dt-post-body"><div class="body markup"><p>Rendered post.</p></div></div>
    <div class="post-end-cta"><h4>Subscribe to Field Reports</h4><p>News from the river.</p>
      <form><input type="email"><button>Subscribe now</button></form></div>
    <div class="post-facepile-container">
      <a href="https://substack.com/@reader"><picture><img src="/reader.png" alt="A reader's avatar"></picture></a>
      <div class="post-facepile-counts"><a>10 Likes</a>∙<a>2 Restacks</a></div>
    </div>
  </article><div class="comments-section"><img src="/commenter.png" alt="A commenter's avatar"></div>`
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAK4B9q8AAAAASUVORK5CYII="
  const page = {
    url,
    html,
    responses: {
      "https://letters.example.org/api/v1/posts/post": JSON.stringify({ body_html: "<p>API post.</p>" }),
    },
    images: { "https://letters.example.org/author-2x.png": png, "https://letters.example.org/reader.png": png },
  }

  const article = await extract(page, undefined, { noComments: true })
  const { bytes, missing } = await makeBook("A field report", [{ article, page }])
  assert.equal(missing, 0)
  const zip = await JSZip.loadAsync(bytes)
  const chapter = new DOMParser().parseFromString(await zip.file("c0.xhtml")!.async("text"), "text/html")
  assert.equal(chapter.images.length, 2)
  assert.equal(chapter.images[0].alt, "The Writer's avatar")
  assert.equal(chapter.images[1].alt, "A reader's avatar")
  assert.ok(Array.from(chapter.images).every(img => zip.file(img.getAttribute("src")!)))
  assert.equal(chapter.querySelector(".post-byline")?.textContent?.trim(), "The Writer · Jan 10, 2023")
  assert.match(chapter.body.textContent ?? "",
    /Notes from the river.*The Writer.*API post\..*Subscribe to Field Reports.*News from the river\..*10 Likes ∙ 2 Restacks/s)
  assert.doesNotMatch(chapter.body.textContent ?? "", /Rendered post|Subscribe now/)
})

test("keeps the voiceover link and rendered gallery when the API supplies article text", async () => {
  const body = `<p>Before the gallery.</p><div class="image-gallery-embed"></div><p>After the gallery.</p>`
  const html = `<meta name="substack:post_id" content="42"><article>${header}
    <div aria-label="Voiceover player"><span>Article voiceover</span><span>0:00</span><span>-9:05</span></div>
    <audio data-testid="audio-element" src="/voiceover.mp3"></audio>
    <div class="dt-post-body"><div class="body markup">
      <figure data-component-name="ImageGallery"><picture><img src="/gallery-a.jpg"></picture>
        <picture><img src="/gallery-b.jpg"></picture><figcaption>Photos from the river</figcaption>
      </figure></div></div></article>`
  const article = await extract({
    url,
    html,
    responses: { "https://letters.example.org/api/v1/posts/post": JSON.stringify({ body_html: body }) },
  }, undefined, { noComments: true })
  const chapter = new DOMParser().parseFromString(article.html, "text/html")
  assert.equal(chapter.querySelector(".post-voiceover a")?.getAttribute("href"), "https://letters.example.org/voiceover.mp3")
  assert.deepEqual(Array.from(chapter.querySelectorAll("figure img"), img => img.getAttribute("src")), [
    "https://letters.example.org/gallery-a.jpg", "https://letters.example.org/gallery-b.jpg",
  ])
  assert.match(chapter.body.textContent ?? "", /Article voiceover -9:05.*Before the gallery\..*Photos from the river.*After the gallery\./s)
})

test("expands the API gallery when the captured page lacks a rendered figure", async () => {
  const gallery = { images: [{ src: "/photo.png" }], caption: "River at dusk" }
  const article = await extract({
    url: "https://letters.substack.com/p/post",
    responses: {
      "https://letters.substack.com/api/v1/posts/post": JSON.stringify({
        title: "A field report", body_html: `<div class="image-gallery-embed" data-attrs='${JSON.stringify({ gallery })}'></div>`,
      }),
    },
  }, undefined, { noComments: true })
  const chapter = new DOMParser().parseFromString(article.html, "text/html")
  assert.equal(chapter.querySelector("figure img")?.getAttribute("src"), "https://letters.substack.com/photo.png")
  assert.equal(chapter.querySelector("figure figcaption")?.textContent, "River at dusk")
})

test("keeps a Substack byline only once when the whole article is the fallback body", async () => {
  const article = await extract({
    url,
    html: `<meta name="substack:post_id" content="42"><article>${header}<p>Fallback post.</p></article>`,
  }, undefined, { noComments: true })
  const chapter = new DOMParser().parseFromString(article.html, "text/html")
  assert.equal(chapter.images.length, 1)
  assert.match(chapter.body.textContent ?? "", /Fallback post/)
})

test("keeps the article capture when a Substack discussion exceeds the extension storage limit", async () => {
  const { window } = new JSDOM(`
    <article class="newsletter-post">${header}
      <div class="dt-post-body"><div class="body markup"><p>The full article.</p></div></div>
      <div class="post-facepile-container"><img src="/reader.png" alt="Reader"></div>
    </article>
    <div id="discussion">${"Reply. ".repeat(215_000)}</div>`, { url })
  let capture: ((message: { action: string }, sender: unknown, send: (page: Capture) => void) => void) | undefined
  const browser = {
    runtime: {
      getManifest: () => ({ version: "test" }),
      onMessage: { addListener: (listener: typeof capture) => { capture = listener } },
    },
    storage: {
      onChanged: { addListener() {} },
      local: { get: async () => ({}) },
    },
  }
  const globals = {
    browser, window, document: window.document, location: window.location, NodeFilter: window.NodeFilter,
  }
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Reflect.get(globalThis, key)]))
  Object.assign(globalThis, globals)
  try {
    await import(new URL("./extension/content.js", import.meta.url).href)
    assert.ok(capture)
    const footer = window.document.querySelector(".post-facepile-container")!
    footer.remove()
    setTimeout(() => window.document.querySelector("article")!.append(footer), 30)
    const page = await new Promise<Capture>(resolve => capture!({ action: "dala-capture" }, null, resolve))
    assert.match(page.html ?? "", /The full article/)
    assert.match(page.html ?? "", /https:\/\/letters\.example\.org\/reader\.png/)
    assert.doesNotMatch(page.html ?? "", /id="discussion"/)
    assert.ok(window.document.querySelector("#discussion"))
  } finally {
    Object.assign(globalThis, previous)
  }
})

test("reads a post's comments from the page's own data, with one request", async () => {
  const data = { post: { id: 42, title: "A field report", body_html: "<p>From the page's data.</p>" } }
  const html = `<html><head><title>A field report</title><script nonce="n" type="application/json" id="preloads-json">${
    JSON.stringify(data).replaceAll("</", "<\\/")}</script></head><body><article>${header}
    <div class="dt-post-body"><div class="body markup"><p>Rendered post.</p></div></div></article></body></html>`
  const asked: string[] = []
  const article = await extract({ url, html }, async address => {
    asked.push(new URL(address).pathname)
    return new Response(JSON.stringify({ comments: [
      { name: "Ann", body: "First!", children: [{ name: "Bo", body: "A reply." }] },
    ] }), { headers: { "Content-Type": "application/json" } })
  })
  assert.deepEqual(asked.filter(path => path.includes("/api/")), ["/api/v1/post/42/comments"])
  assert.match(article.html, /Substack Comments[\s\S]*Ann[\s\S]*First![\s\S]*Bo[\s\S]*A reply\./)
})
