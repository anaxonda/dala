import assert from "node:assert/strict"
import test from "node:test"
import JSZip from "jszip"
import { makeEpub } from "../library.ts"
import { createWorkerDom } from "../worker-dom.ts"
import { captureUrl } from "./url-engine.ts"

const story = "https://publisher.example/story"
const picture = "https://publisher.example/large.jpg"
const unrelated = "https://publisher.example/unrelated"
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const article = `<head data-account="private-metadata">
  <title>The lake survey</title><link rel="next" href="${unrelated}"></head>
  <nav>private-metadata</nav>
  <article><h1>The lake survey</h1><p>A watershed team measured the lake level.</p>
  <img data-src="/large.jpg" alt="The lake">
  <script>private-metadata</script><form><input value="private-metadata"></form>
  <div hidden>private-metadata</div></article>`
const pages = [
  {
    site: "Hacker News",
    url: "https://news.ycombinator.com/item?id=123",
    html: `<title>Study | Hacker News</title><span class="titleline"><a href="${story}">Study</a></span>
      <table class="comment-tree"><tr class="comtr" id="321"><td class="commtext">The map provides context.</td></tr></table>`,
  },
  {
    site: "Reddit",
    url: "https://www.reddit.com/r/lakes/comments/123/study/",
    html: `<shreddit-post post-title="Study" content-href="${story}"></shreddit-post>`,
    api: "https://www.reddit.com/r/lakes/comments/123/study.json?raw_json=1",
    json: [
      {data:{children:[{kind:"t3",data:{
        title:"Study", url:story, preview:{images:[{source:{url:picture}}]}, credentials:"private-metadata",
      }}]}},
      {data:{children:[{kind:"t1",data:{author:"reader", body:"The map provides context.", token:"private-metadata"}}]}},
    ],
  },
]

for (const {site, url, html, api, json} of pages) {
  test(`captures the ${site} story, discussion and pictures and exports them from the saved capture`, async () => {
    const requested: string[] = []
    const capture = await captureUrl(url, new AbortController().signal, async address => {
      requested.push(address)
      if (address === url) return new Response(html, {headers:{"Content-Type":"text/html"}})
      if (address === api) return Response.json(json)
      if (address === story) return new Response(article, {headers:{"Content-Type":"text/html"}})
      if (address === picture) return new Response(png, {headers:{"Content-Type":"image/png"}})
      return new Response(null, {status:404})
    })
    assert.equal(capture.via, "extension")
    assert.match(capture.responses?.[story] ?? "", /watershed team/)
    assert.equal(capture.images?.[picture], "data:image/png;base64,iVBORw0KGgo=")
    assert.doesNotMatch(JSON.stringify(capture), /private-metadata/)
    assert.deepEqual(requested, [url, ...(api ? [api] : []), story, picture])

    // The public library binds this DOM parser when it runs in a worker.
    const {DOMParser, XMLSerializer} = createWorkerDom()
    Object.assign(globalThis, {DOMParser, XMLSerializer})
    try {
      const network: string[] = []
      const result = await makeEpub([capture], {images:"full", fetcher:async address => {
        network.push(address)
        return new Response(null, {status:404})
      }})
      const book = await JSZip.loadAsync(result.epub)
      const chapters = await Promise.all(book.file(/\.xhtml$/).map(file => file.async("string")))
      assert.match(chapters.join("\n"), /A watershed team measured the lake level/)
      assert.match(chapters.join("\n"), /The map provides context/)
      assert.ok(book.file(/\.png$/).length)
      assert.ok(!network.includes(story) && !network.includes(picture))
      assert.deepEqual(result.omitted, [])
    } finally {
      Reflect.deleteProperty(globalThis, "DOMParser")
      Reflect.deleteProperty(globalThis, "XMLSerializer")
    }
  })
}

test("reports verification, sign-in and gone pages", async () => {
  for (const [response, message] of [
    [new Response("<title>Just a moment...</title>"), "blocked"],
    [new Response('<title>Log in</title><form><input type="password"></form>'), "login"],
    [new Response(null, {status:410}), "gone"],
    [new Response(null, {status:408}), "timeout"],
    [new Response("%PDF-1.7", {headers:{"Content-Type":"application/pdf"}}), "unsupported"],
  ] as const) {
    await assert.rejects(captureUrl(story, new AbortController().signal, async () => response), {message})
  }
})
