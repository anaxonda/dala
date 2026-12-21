import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { discoverFeedLinks, extractWithContent } from "./content.ts"
import type { Fetcher } from "./types.ts"

const { window } = new JSDOM("")
Object.assign(globalThis, { window, DOMParser: window.DOMParser })

function replay(responses: Record<string, string | object>, calls: string[] = []): Fetcher {
  return async url => {
    calls.push(url)
    const body = responses[url]
    if (body === undefined) return new Response(null, { status: 404 })
    return typeof body === "string" ? new Response(body) : Response.json(body)
  }
}

const wordpress = {
  url: "https://example.wordpress.com/post",
  html: `<h1>Stream survey notes</h1><article><div class="entry-content"><p>Article body</p></div></article>
    <ol class="comment-list"><li class="comment"><div class="comment-author"><cite>Fern</cite></div>
    <div class="comment-content">Survey reply</div></li></ol>`,
}

test("can keep only the article or only the comments", async () => {
  const article = await extractWithContent(wordpress, { noComments: true })
  assert.match(article.html, /Article body/)
  assert.doesNotMatch(article.html, /Survey reply/)
  const comments = await extractWithContent(wordpress, { commentsOnly: true })
  assert.match(comments.html, /Survey reply/)
  assert.doesNotMatch(comments.html, /Article body/)
  await assert.rejects(extractWithContent(wordpress, { noComments: true, commentsOnly: true }), /Choose either/)
})

test("adds the matching Hacker News discussion without fetching the article twice", async () => {
  const lookup = new URL("https://hn.algolia.com/api/v1/search")
  lookup.searchParams.set("tags", "story")
  lookup.searchParams.set("restrictSearchableAttributes", "url")
  lookup.searchParams.set("query", wordpress.url)
  const detail = "https://hn.algolia.com/api/v1/items/42"
  const calls: string[] = []
  const result = await extractWithContent(wordpress, { hnComments: true }, replay({
    [lookup.href]: { hits: [
      { url: "https://other.example.org/post", objectID: "9", num_comments: 40 },
      { url: wordpress.url, objectID: "17", num_comments: 2 },
      { url: "http://www.example.wordpress.com/post/?utm_source=hn", objectID: "42", num_comments: 20 },
    ] },
    [detail]: { title: "Stream survey discussion", url: wordpress.url, children: [{ text: "Hacker News reply" }] },
  }, calls))
  assert.deepEqual(calls, [lookup.href, detail])
  assert.match(result.html, /Survey reply/)
  assert.match(result.html, /Hacker News reply/)
})

test("no comments skips separate discussion requests for Hacker News and Substack", async () => {
  const hn = "https://news.ycombinator.com/item?id=42"
  const story = "https://hn.algolia.com/api/v1/items/42"
  const newsletter = "https://example.substack.com/p/post"
  const post = "https://example.substack.com/api/v1/posts/post"
  const calls: string[] = []
  const fetcher = replay({
    [story]: { title: "Field notes", text: "Story body", kids: [43] },
    [post]: { id: 5, title: "Newsletter", body_html: "Newsletter body" },
  }, calls)
  assert.match((await extractWithContent({ url: hn }, { noComments: true }, fetcher)).html, /Story body/)
  assert.match((await extractWithContent({ url: newsletter }, { noComments: true }, fetcher)).html, /Newsletter body/)
  assert.deepEqual(calls, [story, post])
})

test("tries Wayback only when requested and the live article fails", async () => {
  const url = "https://example.org/missing"
  const lookup = new URL("https://archive.org/wayback/available")
  lookup.searchParams.set("url", url)
  const archived = "https://web.archive.org/web/20250101000000/" + url
  const calls: string[] = []
  const fetcher = replay({
    [lookup.href]: { archived_snapshots: { closest: { available: true, url: archived } } },
    [archived]: '<h1>Stream survey</h1><div id="wm-ipp-base">Archive toolbar</div><article><p>Archived article body</p></article>',
  }, calls)
  await assert.rejects(extractWithContent({ url }, {}, fetcher), /No readable content/)
  assert.deepEqual(calls, [url])
  calls.length = 0
  const result = await extractWithContent({ url }, { archive: true }, fetcher)
  assert.deepEqual(calls, [url, lookup.href, archived])
  assert.equal(result.url, url)
  assert.match(result.html, /Archived article body/)
  assert.doesNotMatch(result.html, /Archive toolbar/)
})

test("applies forum page selections and ends at the page limit", async () => {
  const url = "https://forum.example.org/threads/stream/"
  const first = '<h1>Stream survey forum</h1><article class="message--post"><div class="message-body">First post</div></article>'
  const second = '<article class="message--post"><div class="message-body">Second post</div></article>'
  const third = '<article class="message--post"><div class="message-body">Third post</div></article>'
  const page = {
    url,
    html: first + '<a href="page-2" rel="next">Next</a>',
    responses: {
      [url + "page-2"]: second + '<a href="page-3" rel="next">Next</a>',
      [url + "page-3"]: third,
    },
  }
  assert.doesNotMatch((await extractWithContent(page, { maxForumPages: 1 })).html, /Second post/)
  const selected = await extractWithContent(page, { forumPages: "2-3" })
  assert.match(selected.html, /Second post/)
  assert.match(selected.html, /Third post/)
  assert.doesNotMatch(selected.html, /First post/)
  const capped = await extractWithContent(page, { forumPages: "2-3", maxForumPages: 2 })
  assert.match(capped.html, /Second post/)
  assert.doesNotMatch(capped.html, /First post|Third post/)
  await assert.rejects(extractWithContent(page, { forumPages: "2-3", maxForumPages: 1 }), /within the forum page limit/)
  await assert.rejects(extractWithContent(page, { forumPages: "0,2" }), /Enter page numbers/)
})

test("adds YouTube thumbnails only on request", async () => {
  const page = {
    url: "https://www.youtube.com/watch?v=FieldLog001",
    html: '<h1>Field notes</h1><ytd-transcript-segment-renderer><span class="segment-timestamp">1:02</span><span class="segment-text">A field recording</span></ytd-transcript-segment-renderer>',
  }
  assert.doesNotMatch((await extractWithContent(page, {})).html, /img.youtube.com/)
  const article = await extractWithContent(page, { thumbnails: true })
  assert.match(article.html, /FieldLog001\/hq1.jpg/)
  assert.match(article.html, /FieldLog001\/hq2.jpg/)
  assert.match(article.html, /FieldLog001\/hq3.jpg/)
})

test("places captured YouTube frames in timestamp order and ignores frames belonging to other videos", async () => {
  const url = "https://www.youtube.com/watch?v=FieldLog001"
  const jpeg = "data:image/jpeg;base64,/9j/4A=="
  const page = {
    url,
    html: ["0:00", "1:04", "2:01"].map((time, index) =>
      `<ytd-transcript-segment-renderer><span class="segment-timestamp">${time}</span><span class="segment-text">Part ${index + 1}</span></ytd-transcript-segment-renderer>`).join(""),
    images: {
      [url + "#dala-frame=140000"]: jpeg,
      ["https://www.youtube.com/watch?v=Different#dala-frame=12000"]: jpeg,
      [url + "#dala-frame=64000"]: jpeg,
      [url + "#dala-frame=72000"]: jpeg,
      [url + "#dala-frame=1000"]: "data:image/svg+xml;base64,invalid",
    },
  }
  const plain = await extractWithContent(page, {})
  assert.doesNotMatch(plain.html, /<img/)
  const article = await extractWithContent(page, { thumbnails: true })
  assert.match(article.html, /Part 2<\/p><img[^>]+64000[^>]+><img[^>]+72000[^>]+><p>.*Part 3<\/p><img[^>]+140000/)
  assert.doesNotMatch(article.html, /img.youtube.com|Different|dala-frame=1000/)
})

test("discovers RSS and Atom links within a date range, newest first if requested", async () => {
  const root = "https://example.org/"
  const atom = "https://example.org/atom.xml"
  const rss = "https://example.org/feed"
  const fetcher = replay({
    [root]: '<link rel="alternate" type="application/atom+xml" href="/atom.xml">',
    [atom]: `<feed xmlns="http://www.w3.org/2005/Atom">
      <entry><link href="/end"/><published>2025-03-31T23:59:59Z</published></entry>
      <entry><link href="/start"/><published>2025-03-01T00:00:00Z</published></entry>
      <entry><link href="/outside"/><updated>2025-04-01T00:00:00Z</updated></entry></feed>`,
    [rss]: '<rss version="2.0"><channel><item><link>https://example.org/mid</link><pubDate>Tue, 11 Mar 2025 00:00:00 GMT</pubDate></item></channel></rss>',
  })
  assert.deepEqual(await discoverFeedLinks([root, rss], { startDate: "2025-03", endDate: "2025-03", newestFirst: true }, fetcher),
    [root + "end", root + "mid", root + "start"])
  await assert.rejects(discoverFeedLinks([root], { startDate: "2025-02-29" }, fetcher), /valid calendar date/)
})

test("discovers dates listed on a blog page without a feed", async () => {
  const url = "https://example.org/articles"
  const fetcher = replay({
    [url]: '<article><h2><a href="/notes">Field notes</a></h2><time datetime="2025-03-11"></time></article>',
  })
  assert.deepEqual(await discoverFeedLinks([url], { startDate: "2025", endDate: "2025" }, fetcher),
    ["https://example.org/notes"])
})

test("newest first alone leaves ordinary links intact until feed discovery is enabled", async () => {
  const url = "https://example.org/rss"
  const calls: string[] = []
  const old = "https://example.org/old"
  const recent = "https://example.org/recent"
  const fetcher = replay({
    [url]: `<rss><channel><item><link>${old}</link><pubDate>2025-01-01</pubDate></item>
      <item><link>${recent}</link><pubDate>2025-03-11</pubDate></item></channel></rss>`,
  }, calls)
  assert.deepEqual(await discoverFeedLinks([url], { newestFirst: true }, fetcher), [url])
  assert.deepEqual(calls, [])
  assert.deepEqual(await discoverFeedLinks([url], { feed: true, newestFirst: true }, fetcher), [recent, old])
  assert.deepEqual(calls, [url])
})

test("uses a sitemap index for dates older than the blog feed and ignores other origins", async () => {
  const root = "https://field.example/"
  const calls: string[] = []
  const fetcher = replay({
    [root]: '<link rel="alternate" type="application/atom+xml" href="https://unrelated.example/feed">',
    [root + "feed"]: '<rss><channel><item><link>/recent</link><pubDate>2025-04-02</pubDate></item></channel></rss>',
    [root + "sitemap.xml"]: `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>${root}posts-sitemap.xml</loc></sitemap>
      <sitemap><loc>https://unrelated.example/sitemap.xml</loc></sitemap>
      <sitemap><loc>${root}sitemap.xml</loc></sitemap>
    </sitemapindex>`,
    [root + "posts-sitemap.xml"]: `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
      <url><loc>${root}older</loc><lastmod>2025-03-05</lastmod></url>
      <url><loc>${root}newer</loc><news:news><news:publication_date>2025-03-20</news:publication_date></news:news><lastmod>2025-04-02</lastmod></url>
      <url><loc>${root}check-the-post</loc></url>
      <url><loc>https://unrelated.example/in-range</loc><lastmod>2025-03-05</lastmod></url>
    </urlset>`,
    [root + "check-the-post"]: '<meta property="article:published_time" content="2025-03-10">',
  }, calls)
  assert.deepEqual(await discoverFeedLinks([root], {
    startDate: "2025-03", endDate: "2025-03", newestFirst: true,
  }, fetcher), [root + "newer", root + "check-the-post", root + "older"])
  assert.ok(calls.every(url => url.startsWith(root)))
  assert.equal(calls.filter(url => url === root + "sitemap.xml").length, 1)
})

test("reads paginated WordPress posts from a same-origin advertised REST base", async () => {
  const root = "https://field.example/"
  const rest = root + "blog/wp-json/wp/v2/posts?per_page=50"
  const calls: string[] = []
  const fixtures = replay({
    [root]: '<link rel="https://api.w.org/" href="/blog/wp-json/?unused=value">',
    [root + "feed"]: "<rss><channel></channel></rss>",
  }, calls)
  const fetcher: Fetcher = async url => {
    if (!url.startsWith(rest)) return fixtures(url)
    calls.push(url)
    return Response.json([{ link: root + (url.includes("page=1") ? "recent" : "old"), date_gmt: url.includes("page=1")
      ? "2025-03-22T00:00:00" : "2025-03-01T00:00:00" }], { headers: { "X-WP-TotalPages": "2" } })
  }
  assert.deepEqual(await discoverFeedLinks([root], {
    startDate: "2025-03", endDate: "2025-03", newestFirst: true,
  }, fetcher), [root + "recent", root + "old"])
  assert.deepEqual(calls.filter(url => url.startsWith(rest)), [
    rest + "&page=1&_fields=link%2Cdate_gmt%2Cdate", rest + "&page=2&_fields=link%2Cdate_gmt%2Cdate",
  ])
})

test("uses a publisher's public same-origin Ghost Content API metadata", async () => {
  const root = "https://field.example/"
  const endpoint = root + "ghost/api/content/posts/?key=1234567890abcdef1234567890&limit=50&page=1&fields=url%2Cpublished_at"
  const calls: string[] = []
  const fetcher = replay({
    [root]: `<script data-ghost="https://unrelated.example" data-key="abcdef1234567890abcdef1234"></script>
      <script data-ghost="${root}?ignored=private" data-key="1234567890abcdef1234567890"></script>`,
    [endpoint]: { posts: [{ url: root + "ghost-post/", published_at: "2025-03-20" }], meta: { pagination: { next: null } } },
  }, calls)
  assert.deepEqual(await discoverFeedLinks([root], { feed: true }, fetcher), [root + "ghost-post/"])
  assert.deepEqual(calls.filter(url => url.includes("/ghost/api/")), [endpoint])
  assert.ok(calls.every(url => url.startsWith(root) && !url.includes("ignored")))
})

test("uses Substack archive offsets and dates even when the API returns short pages", async () => {
  const root = "https://field.substack.com/"
  const archive = root + "api/v1/archive?sort=new&limit=50&offset="
  const calls: string[] = []
  const fetcher = replay({
    [root + "rss.xml"]: "<rss><channel></channel></rss>",
    [archive + "0"]: [{ canonical_url: root + "p/new", post_date: "2025-03-25" }],
    [archive + "1"]: [{ slug: "old", post_date: "2025-03-01" }],
    [archive + "2"]: [],
  }, calls)
  assert.deepEqual(await discoverFeedLinks([root], {
    startDate: "2025-03", endDate: "2025-03",
  }, fetcher), [root + "p/old", root + "p/new"])
  assert.deepEqual(calls.filter(url => url.startsWith(archive)), [archive + "0", archive + "1", archive + "2"])
})

test("crawls linked blog archives and relative older pages without crossing origins or repeating pages", async () => {
  const root = "https://field.example/"
  const post = (name: string, date: string) =>
    `<article><h2><a href="/${name}">${name}</a></h2><time datetime="${date}">${date}</time></article>`
  const calls: string[] = []
  const fetcher = replay({
    [root]: '<nav><a href="/journal/archive/">Archive</a></nav>',
    [root + "journal/archive/"]: post("new", "2025-03-29") + '<a href="page/2/" rel="next">Older</a>',
    [root + "journal/archive/page/2/"]: post("old", "2025-03-15") + post("earlier", "2025-01-01") +
      '<a href="/journal/archive/" rel="next">Archive root</a><a href="https://unrelated.example/" rel="next">Other blog</a>',
  }, calls)
  assert.deepEqual(await discoverFeedLinks([root], {
    startDate: "2025-03", endDate: "2025-03", newestFirst: true,
  }, fetcher), [root + "new", root + "old"])
  assert.equal(calls.filter(url => url === root + "journal/archive/").length, 1)
  assert.ok(calls.every(url => url.startsWith(root)))
})

test("stops a looping archive crawl even when each page links to a distinct URL", async () => {
  const root = "https://field.example/"
  let calls = 0
  const result = await discoverFeedLinks([root], { feed: true }, async url => {
    calls++
    const page = Number(new URL(url).searchParams.get("page"))
    return url === root || page > 0
      ? new Response(`<article><h2><a href="/post">Post</a></h2><time datetime="2025-03-15"></time></article>
          <a href="?page=${page + 1}" rel="next">Older</a>`)
      : new Response(null, { status: 404 })
  })
  assert.deepEqual(result, [root + "post"])
  assert.ok(calls < 30, `made ${calls} requests`)
})

test("checks a site's sitemap when a pasted feed contains only newer posts", async () => {
  const root = "https://field.example/"
  const rss = root + "feed"
  const fetcher = replay({
    [rss]: "<rss><channel><item><link>/recent</link><pubDate>2025-04-02</pubDate></item></channel></rss>",
    [root + "sitemap.xml"]: `<urlset><url><loc>${root}old</loc><lastmod>2025-03-01</lastmod></url></urlset>`,
  })
  assert.deepEqual(await discoverFeedLinks([rss], {
    startDate: "2025-03", endDate: "2025-03",
  }, fetcher), [root + "old"])
})
