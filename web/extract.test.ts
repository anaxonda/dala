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

test("chooses readable author metadata from captured article and page schemas", async () => {
  const heading = '<main><article><h1>Reported story</h1><p>What the reporters found.</p></article></main>'
  const script = (nodes: unknown) => `<script type="application/ld+json">${JSON.stringify(nodes)}</script>`
  const cases: { url: string; head: string; author: string }[] = [
    {
      url: "https://www.theguardian.com/news/story",
      head: '<meta property="article:author" content="https://example.org/first,https://example.org/second">' +
        script({ "@type": "NewsArticle", author: [{ name: "Oliver Milman" }, { name: "Ian Sample" }] }),
      author: "Oliver Milman; Ian Sample",
    }, {
      url: "https://arstechnica.com/science/2022/07/story/",
      head: script({ "@graph": [
        { "@type": "WebPage", author: { name: "Editorial staff" } },
        { "@type": ["CreativeWork", "NewsArticle"], author: { "@id": "#editor" } },
        { "@type": "Person", "@id": "#editor", name: "John Timmer" },
      ] }),
      author: "John Timmer",
    }, {
      url: "https://science.nasa.gov/mission/story/",
      head: '<meta name="generator" content="WordPress">' +
        script({ "@graph": [{ "@type": "Article", author: { name: "Marty McCoy" } }] }),
      author: "Marty McCoy",
    }, {
      url: "https://science.nasa.gov/mission/story/",
      head: '<meta name="generator" content="WordPress"><meta name="twitter:creator" content="@NASA">' +
        '<meta name="twitter:label1" content="Written by"><meta name="twitter:data1" content="Marty McCoy">',
      author: "Marty McCoy",
    }, {
      url: "https://www.quantamagazine.org/year-in-math/",
      head: script({ "@graph": [{ "@type": "WebPage", author: { name: "Jordana Cepelewicz" } }] }),
      author: "Jordana Cepelewicz",
    }, {
      url: "https://aeon.co/essays/language/",
      head: '<script type="application/ld+json">{bad json}</script>' +
        script([{ "@type": "Article", author: [{ name: "Lane Greene" }] }]),
      author: "Lane Greene",
    },
  ]
  for (const { url, head, author } of cases) {
    const article = await extract({ url, html: `<head><title>Reported story</title>${head}</head>${heading}` })
    assert.equal(article.author, author, url)
  }
})

test("recognizes a personal-site heading as the linked Hacker News chapter title and byline", async () => {
  const url = "https://news.ycombinator.com/item?id=7"
  const publisher = "https://example.org/article"
  const response = JSON.stringify({ title: "Linked post", author: "submitter", url: publisher })
  const story = (title: string) => `<title>${title}</title>
    <header><h1><a class="website-title" href="/">Alex Doe</a></h1></header>
    <main><article><h1>My article</h1><p>A paragraph written by the publisher.</p></article></main>`
  const makeCapture = (title: string): Capture => ({
    url,
    responses: { "https://hn.algolia.com/api/v1/items/7": response, [publisher]: story(title) },
  })
  const personal = await extract(makeCapture("ADoe"))
  assert.equal(personal.title, "Linked post")
  assert.equal(personal.author, "submitter")
  assert.deepEqual(personal.linkedArticle, { url: publisher, title: "Alex Doe", author: "Alex Doe" })
  const other = await extract(makeCapture("Technical blog"))
  assert.equal(other.linkedArticle?.author, undefined)
})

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

test("keeps a rendered lead figure whose URL differs from the social preview", async () => {
  const lead = '<img src="/lead.jpg" loading="eager" alt="Galaxy cluster">'
  const content = '<p>The telescope recorded a distant galaxy cluster in a field of stars. ' +
    'The article describes its optics and how astronomers reconstructed the image.</p>'
  for (const figure of [
    `<figure>${lead}<figcaption>The first telescope image.</figcaption></figure>`,
    '<header><div class="lead-asset"><figure><img src="/lead.jpg" alt="Galaxy cluster"></figure></div></header>',
  ]) {
    const article = await extract({
      url: "https://example.org/telescope",
      html: `<title>Telescope</title><meta property="og:image" content="https://example.org/social.jpg">
        <meta property="article:author" content="https://example.org/people/fern">
        <article><h1>Telescope</h1><a rel="author" href="/people/fern">Fern</a>${figure}
          <div data-gu-name="standfirst"><p>The published article’s introductory summary.</p></div>
          <div>${content.repeat(8)}</div>
        </article>`,
    })
    const body = parse(article.html)
    assert.equal(body.querySelectorAll('img[src="https://example.org/lead.jpg"]').length, 1)
    assert.equal(body.querySelectorAll('img[src="https://example.org/social.jpg"]').length, 0)
    assert.equal(article.author, "Fern")
    assert.equal((body.body.textContent ?? "").match(/introductory summary/g)?.length, 1)
    if (figure.includes("figcaption")) {
      assert.equal(body.querySelector('figcaption')?.textContent, "The first telescope image.")
    }
  }
})

test("retains HN HTML fallback bylines when profile links have no class", async () => {
  const article = await extract({
    url: "https://news.ycombinator.com/item?id=9",
    html: `<table><tr><td><span class="titleline"><a href="item?id=9">Ask HN</a></span></td></tr>
      <tr><td class="subtext"><a href="user?id=atlas">atlas</a></td></tr></table>
      <table class="comment-tree"><tr class="comtr" id="10"><td class="default">
        <span class="comhead"><a href="user?id=fern">fern</a></span>
        <div class="commtext">A retained comment.</div>
      </td></tr></table>`,
  })
  assert.equal(article.author, "atlas")
  assert.match(parse(article.html).querySelector(".comment-header")?.textContent ?? "", /^fern/)
})

test("preserves section headings on a custom Substack domain without API metadata", async () => {
  const article = await extract({url:"https://letters.example/p/report",html:
    '<h1 class="post-title">Field study</h1><h3 class="subtitle">An update</h3>' +
    '<div class="dt-post-body"><div class="body markup"><p>Text</p><h1 class="header-anchor-post">Results</h1><p>Findings</p></div></div>'})
  assert.match(article.html,/An update[\s\S]*Text[\s\S]*Results[\s\S]*Findings/)
  assert.equal(article.tocTitle,"Field study")
})

test("keeps a dated header credit without copying the header menu", async () => {
  const article = await extract({url:"https://example.org/post",html:
    '<article><header><time>June 2</time><h1>News</h1><a href="/author/test"><bdi>Alex</bdi></a>' +
    '<span>8 minute read</span><button>Copy link</button></header><div><p>'+"Long article. ".repeat(80)+'</p></div></article>'})
  assert.equal(article.author,"Alex")
  const text = parse(article.html).body.textContent!
  assert.match(text,/June 2.*Alex.*8 minute read/)
  assert.equal(text.match(/Alex/g)?.length,1)
  assert.doesNotMatch(article.html,/Copy link/)
})

test("uses the article publisher and original publication date from structured data", async () => {
  const html = `<title>Lab notes</title><script type="application/ld+json">{"@graph":[
    {"@type":"Person","name":"Editor","datePublished":"1999-03-01"},
    {"@type":"BlogPosting","datePublished":"2023-01-10T11:10:00Z","publisher":{"name":"Science weekly"}}
  ]}</script><article><p>A report from a day in the lab.</p></article>`
  const article = await extract({url:"https://example.org/post", html})
  assert.equal(article.publicationDate, "2023-01-10")
  assert.equal(article.siteName, "Science weekly")
})

test("falls back to another public YouTube track when the preferred captions are empty", async () => {
  const url = "https://www.youtube.com/watch?v=FieldLog001"
  const timedText = "https://www.youtube.com/api/timedtext?v=FieldLog001"
  const english = timedText + "&lang=en"
  const automatic = english + "&kind=asr"
  const player = {
    videoDetails: { title: "Field notes", author: "Weather Club" },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { baseUrl: timedText + "&lang=it", languageCode: "it" },
          { baseUrl: english, languageCode: "en" },
          { baseUrl: automatic, languageCode: "en", kind: "asr" },
        ],
      },
    },
  }
  const calls: string[] = []
  const article = await extract({
    url, html: `<html lang="en-US"><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script></html>`,
  }, async request => {
    calls.push(request)
    return new Response(request === automatic ? '<transcript><text start="14">Readable captions.</text></transcript>' : '')
  })
  assert.deepEqual(calls, [english, automatic])
  assert.match(article.html, /Readable captions/)
  assert.match(article.html, /t=14s/)
})

test("does not turn video controls or a block page into an article", async () => {
  await assert.rejects(extract({url:"https://www.youtube.com/watch?v=FieldLog001",
    html:"<title>Lecture</title><p>0:00 / 15:04 • Watch full video</p>"}), /No transcript/)
  await assert.rejects(extract({url:"https://example.org/news",
    html:"<title>Attention Required! | Cloudflare</title><article><p>Why have I been blocked?</p></article>"}), /blocked access/)
  await assert.rejects(extract({url:"https://www.reddit.com/r/news/comments/123/post/",
    html:"<title>Reddit</title><div id='root'></div>"}), /Reddit/)
})

test("Wikipedia fundraising dialogs stay out of the article and translation", async () => {
  const html = `<title>Drainage basin</title><div class="mw-page-container">
    <div id="siteNotice"><div id="frb-main" aria-label="fundraising banner">
      <p>${"Thank you for visiting Wikipedia. Please donate. ".repeat(90)}</p>
      <img src="/fundraiser.png"></div></div>
    <main><p>Drainage basin is a geographic term about rivers.</p></main>
    <div class="frb-dialog"><p>Make a donation</p></div></div>`
  const article = await extract({url:"https://simple.wikipedia.org/wiki/Drainage_basin", html})
  assert.match(article.html, /geographic term/)
  assert.doesNotMatch(article.html, /donat|fundraiser|Thank you/)
})

test("distinguishes a verification interstitial from an empty story and retries only in the extension", async () => {
  const url = "https://www.smithsonianmag.com/article/"
  const html = "<title>Just a moment...</title><main>Performing security verification</main>"
  const fetcher = async () => new Response("<title>Museum</title><article><p>Portable writing desks in the collection.</p></article>")
  const article = await extract({url, html, via:"extension"}, fetcher)
  assert.match(article.html, /writing desks/)
  await assert.rejects(extract({url,html,via:"bookmarklet"},fetcher), /wait for the check to finish/)
  await assert.rejects(extract({url,html,via:"extension"},async()=>new Response(html,{status:403})), /wait for the check to finish/)
})


test("rejects verification copy and empty challenge shells without losing a real article", async () => {
  const url = "https://example.org/feature"
  for (const html of [
    "<title>Verifying you are human...</title><p>Security check</p>",
    "<h1>Verify you are human</h1><p>Please wait.</p>",
    '<title>Museum</title><article></article><form id="challenge-form"></form>',
    '<title>Museum</title><main><script src="/cdn-cgi/challenge-platform/x"></script></main>',
  ]) {
    await assert.rejects(extract({url,html}), /Open the page, wait for the check to finish, then add it again/)
    await assert.rejects(extract({url,via:"extension"},async()=>new Response(html)), /wait for the check/)
  }
  const prose = "A museum article on verifying you are human. This paragraph is readable. ".repeat(4)
  const result = await extract({url,html:'<title>Just a moment...</title><article><h1>Museum</h1><p>'+prose+'</p></article><form id="challenge-form"></form>'})
  assert.match(result.html,/A museum article/)
})
