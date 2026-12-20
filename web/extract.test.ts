import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { JSDOM } from "jsdom"
import { extract } from "./extract.ts"
import type { Capture } from "./types.ts"

const { window } = new JSDOM("")
Object.assign(globalThis, { window, DOMParser: window.DOMParser })
const parse = (html: string): Document => new DOMParser().parseFromString(html, "text/html")

interface Fixture {
  url: string
  html?: string
  responses?: Record<string, { file: string; content_type: string }>
}
async function fixture(driver: string): Promise<Capture> {
  const directory = new URL(`../tests/fixtures/golden/${driver}/`, import.meta.url)
  const load = (file: string) => readFile(new URL(file, directory), "utf8")
  const { url, html, responses } = JSON.parse(await load("case.json")) as Fixture
  const records = await Promise.all(Object.entries(responses ?? {})
    .filter(([, { content_type }]) => !content_type.startsWith("image/"))
    .map(async ([key, { file }]) => [key, await load(file)]))
  return { url, html: html ? await load(html) : undefined, responses: Object.fromEntries(records) }
}

test("replays the captured Hacker News story and its nested discussion", async () => {
  const article = await extract(await fixture("hn"))
  assert.equal(article.title, "Ask HN: What makes a good field notebook?")
  assert.equal(article.author, "atlas")
  const doc = parse(article.html)
  assert.match(doc.body.textContent ?? "", /Ruling and legibility matter more than weight/)
  assert.match(doc.querySelector(".comments ol ol")?.textContent ?? "", /I will test this on the next survey/)
  assert.equal(doc.querySelector(".comments ol ol .comment-body a")?.getAttribute("href"), "https://example.org/survey")
})

test("reads Hacker News through Algolia and extracts an external linked article", async () => {
  const calls: string[] = []
  const article = await extract({ url: "https://news.ycombinator.com/item?id=9" }, async url => {
    calls.push(url)
    if (url === "https://hn.algolia.com/api/v1/items/9") {
      return Response.json({
        title: "Discussion title", author: "atlas", url: "https://example.org/page",
        children: [{ text: "A useful comment.", author: "fern" }],
      })
    }
    if (url === "https://example.org/page") {
      return new Response('<article><p>Linked article. Read the <a href="details">details</a>.</p></article>')
    }
    return new Response(null, { status: 404 })
  })
  assert.deepEqual(calls, ["https://hn.algolia.com/api/v1/items/9", "https://example.org/page"])
  assert.match(article.html, /Linked article/)
  assert.match(article.html, /href="https:\/\/example.org\/details"/)
  assert.match(article.html, /A useful comment/)
})

test("preserves captured same-site Hacker News comment pages without the API", async () => {
  const url = "https://news.ycombinator.com/item?id=9"
  const next = url + "&p=2"
  const comments = (text: string) => `<table class="comment-tree"><tr class="comtr"><td>${text}</td></tr></table>`
  const article = await extract({
    url,
    html: '<title>Hacker News example</title>' + comments("First page") +
      '<a href="item?id=9&p=2" class="morelink">More</a>',
    responses: { [next]: comments("Additional discussion") },
  })
  assert.match(article.html, /First page/)
  assert.match(article.html, /Additional discussion/)
})

test("replays the Reddit listing and decodes comments while keeping reply nesting", async () => {
  const article = await extract(await fixture("reddit"))
  assert.equal(article.title, "Recording rainfall")
  assert.equal(article.author, "u/moss")
  const doc = parse(article.html)
  assert.match(doc.querySelector(".md")?.textContent ?? "", /Does anyone compare readings/)
  assert.match(doc.querySelector(".comments ol ol")?.textContent ?? "", /I can check them again tomorrow/)
})

test("reads captured Reddit posts when the JSON endpoint is unavailable", async () => {
  const article = await extract({
    url: "https://www.reddit.com/r/Logs/comments/abc123/field_notes/",
    html: `<shreddit-post post-title="Field notes" author="sam"><div slot="text-body"><p>Stream gauge notes.</p></div></shreddit-post>
      <shreddit-comment author="mo" thingid="t1_x"><div slot="comment">Useful readings.</div></shreddit-comment>
      <shreddit-comment author="sam" parentid="t1_x"><div slot="comment">Thanks for the note.</div></shreddit-comment>`,
  }, async () => new Response(null, { status: 403 }))
  assert.match(article.html, /Stream gauge notes/)
  assert.match(parse(article.html).querySelector(".comments ol ol")?.textContent ?? "", /Thanks for the note/)
})

test("detects a custom-domain Substack and replays its captured comments", async () => {
  const article = await extract(await fixture("substack"))
  assert.equal(article.title, "The city after rain")
  assert.equal(article.author, "Rain Observer")
  const doc = parse(article.html)
  assert.equal(doc.querySelector("a")?.getAttribute("href"), "https://letters.example.org/p/market-square")
  assert.match(doc.querySelector(".comments ol ol")?.textContent ?? "", /I will take the ramp/)
})

test("uses a Substack API post before captured page markup and paginates comments", async () => {
  const article = await extract({
    url: "https://letters.substack.com/p/post",
    html: "<title>Fallback</title><article>Captured fallback</article>",
    responses: {
      "https://letters.substack.com/api/v1/posts/post": JSON.stringify({
        title: "API title", id: 42, body_html: "<p>API post text.</p>",
        publishedBylines: [{ name: "Author" }],
      }),
      "https://letters.substack.com/api/v1/posts/42/comments?offset=0": JSON.stringify({
        comments: [{ name: "First reader", body: "First comment." }], has_more: true,
      }),
      "https://letters.substack.com/api/v1/posts/42/comments?offset=1": JSON.stringify({
        comments: [{ name: "Next reader", body: "Second comment." }],
      }),
    },
  })
  assert.equal(article.title, "API title")
  assert.equal(article.author, "Author")
  assert.match(article.html, /API post text/)
  assert.match(article.html, /First comment/)
  assert.match(article.html, /Second comment/)
  assert.doesNotMatch(article.html, /Captured fallback/)
})

test("replays both YouTube transcript renderers with links at minute boundaries", async () => {
  const article = await extract(await fixture("youtube"))
  assert.equal(article.title, "Setting up a rain gauge")
  assert.equal(article.author, "Weather Club")
  const doc = parse(article.html)
  assert.match(doc.body.textContent ?? "", /Place the collector away from a tree/)
  assert.deepEqual(Array.from(doc.querySelectorAll(".youtube-timestamp")).map(link => [
    link.textContent, link.getAttribute("href"),
  ]), [
    ["0:00", "https://www.youtube.com/watch?v=FieldLog001&t=0s"],
    ["1:02", "https://www.youtube.com/watch?v=FieldLog001&t=62s"],
  ])
})

test("reads captured YouTube timed text without calling the live player", async () => {
  const article = await extract({
    url: "https://www.youtube.com/watch?v=FieldLog001",
    responses: {
      "https://www.youtube.com/api/timedtext?v=FieldLog001&fmt=json3": JSON.stringify({
        events: [{ tStartMs: 61200, segs: [{ utf8: "One " }, { utf8: "<two>" }] }],
      }),
    },
  })
  assert.match(article.html, /One &lt;two&gt;/)
  assert.match(article.html, /t=61s/)
})

test("replays WordPress article text and nested comments", async () => {
  const article = await extract(await fixture("wordpress"))
  assert.equal(article.title, "Preparing for the spring survey")
  assert.equal(article.author, "Survey Editor")
  const doc = parse(article.html)
  assert.match(doc.body.textContent ?? "", /numbered pages/)
  assert.match(doc.querySelector(".comments ol ol")?.textContent ?? "", /Yes, enter from the gravel path/)
  assert.doesNotMatch(article.html, /class="entry-title"/)
})

test("replays forum pages and resolves links from their source pages", async () => {
  const article = await extract(await fixture("forum"))
  assert.equal(article.title, "Stream survey equipment")
  const doc = parse(article.html)
  assert.equal(doc.querySelectorAll(".forum-post").length, 2)
  assert.match(doc.querySelector("#p_post-1001")?.textContent ?? "", /folding ruler/)
  assert.match(doc.querySelector("#p_post-1002 blockquote")?.textContent ?? "", /folding ruler/)
  assert.equal(doc.querySelector("#p_post-1002 a")?.getAttribute("href"), "https://forum.example.org/equipment/rulers")
})

test("extracts a generic page, preserving its lazy image and caption", async () => {
  const article = await extract(await fixture("generic"))
  assert.equal(article.title, "How stream markers are read")
  assert.equal(article.author, "Watershed Desk")
  const doc = parse(article.html)
  assert.match(doc.querySelector("figcaption")?.textContent ?? "", /staff gauge at the marked platform/)
  assert.equal(doc.querySelector("img")?.getAttribute("src"), "https://example.org/media/marker.png")
  assert.equal(doc.querySelector("a")?.getAttribute("href"), "https://example.org/maps/basin")
  assert.doesNotMatch(article.html, /Site index and contact details/)
})

test("cleans publisher navigation and strips active content in article fragments", async () => {
  const article = await extract({
    url: "https://example.org/story",
    html: `<title>Creek study</title><base href="https://unrelated.example/"><article>
      <div class="social-share">Share on social media</div><p>Read the <a href="notes">field notes</a>.</p>
      <script>unsafe</script><a href="javascript:void(0)">Skip</a>
      <figure><button><img data-src="/gauge.jpg" onclick="void(0)"></button>
        <div class="image-credit">Credit Person</div><figcaption>Gauge near the creek.</figcaption>
      </figure></article>`,
  })
  assert.match(article.html, /https:\/\/example.org\/notes/)
  assert.match(article.html, /https:\/\/example.org\/gauge.jpg/)
  assert.match(article.html, /<figcaption>Gauge near the creek. Credit Person<\/figcaption>/)
  assert.doesNotMatch(article.html, /<script|javascript:|onclick=|Share on social media|unrelated.example/)
})

test("rejects unreadable captures and non-web source URLs", async () => {
  await assert.rejects(extract({ url: "https://example.org/" }), /No readable content/)
  await assert.rejects(extract({ url: "file:///etc/hosts" }), /valid HTTP or HTTPS/)
})

test("keeps both columns and figures of one story, excluding unrelated cards", async () => {
  const article = await extract({
    url: "https://example.org/space/",
    html: `<main><article><header><h1>Outer space</h1><p>Overview</p><img class="intro-image" src="/lead.jpg"></header><div class="post-content post-content-double">
      <p>The first half.</p><figure><img src="/view.jpg"><figcaption>First view</figcaption></figure>
      </div><aside>Related</aside><div class="post-content post-content-double"><p>The second half.</p></div>
      </article><article><div class="post-content"><p>Another story</p></div></article></main>`,
  })
  assert.match(article.html, /Overview[\s\S]*lead\.jpg[\s\S]*first half[\s\S]*First view[\s\S]*second half/)
  assert.doesNotMatch(article.html, /Related|Another story/)
})

test("keeps the full Discourse discussion instead of selecting a linked preview", async () => {
  const article = await extract({
    url: "https://example.org/t/thread/3",
    html: `<title>Thread</title><div class="crawler-post" id="post_1">
      <span class="creator"><span itemprop="name">First</span></span>
      <div class="post" itemprop="text"><p>Original post</p><article>Preview</article></div></div>
      <div class="crawler-post" id="post_2"><div class="post" itemprop="text"><p>Reply</p></div></div>`,
  })
  assert.equal(parse(article.html).querySelectorAll(".forum-post").length, 2)
  assert.match(article.html, /First[\s\S]*Original post[\s\S]*Reply/)
})

test("preserves classic WordPress comments when a reply list follows its parent", async () => {
  const article = await extract({
    url: "https://example.org/wordpress",
    html: `<title>Classic WordPress</title><meta name="generator" content="WordPress.com">
      <article class="entry-content"><p>The post.</p></article>
      <ol class="commentlist">
        <li class="comment"><cite class="comment-author">Fern</cite>
          <div class="contenttext"><p>The first comment.</p></div>
        </li>
        <ul class="children"><li class="comment"><cite class="comment-author">Ivy</cite>
          <div class="contenttext"><p>A nested reply.</p></div>
        </li></ul>
        <li class="comment"><cite class="comment-author">Oak</cite>
          <div class="contenttext"><p>The second comment.</p></div>
        </li>
      </ol>`,
  })
  const doc = parse(article.html)
  const comments = Array.from(doc.querySelectorAll(".comments > ol > li"))
  assert.equal(comments.length, 2)
  assert.match(comments[0].textContent ?? "", /Fern.*The first comment/s)
  assert.match(comments[0].querySelector("ol li")?.textContent ?? "", /Ivy.*A nested reply/s)
  assert.match(comments[1].textContent ?? "", /Oak.*The second comment/s)
})
