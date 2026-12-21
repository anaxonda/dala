import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { extract } from "./extract.ts"

const { window } = new JSDOM("")
Object.assign(globalThis, { window, DOMParser: window.DOMParser })
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html")
const url = "https://forum.example.org/t/solver-examples/102741"
const picture = "https://images.example.org/original/plot.png"
const metadata = `<title>Forum topic and category</title><meta property="og:image" content="${picture}">
  <meta name="twitter:image" content="${picture}"><meta property="og:image:alt" content="Solver overview">`

test("keeps the Discourse topic image, numbered posts, displayed date, and replies", async () => {
  const html = metadata + `<div id="topic-title"><h1>Solver examples</h1></div>
    <div class="topic-post"><article id="post_1">
      <a class="username">Datseris</a><a title="Post date"><span data-time="1691828931208">Aug 2023</span></a>
      <div class="cooked"><p>Does anyone have an example?</p></div>
    </article></div>
    <div class="topic-post"><article id="post_2">
      <a class="username">Julia</a><div class="cooked"><p>Here is a reply.</p><img src="/reply.png"></div>
    </article></div>`
  const article = await extract({ url, html })
  const body = parse(article.html).body
  assert.equal(article.title, "Solver examples")
  assert.equal(body.firstElementChild?.querySelector("img")?.getAttribute("src"), picture)
  assert.equal(body.querySelector("#p_post_1 time")?.textContent, "Aug 2023")
  assert.equal(body.querySelector("#p_post_1 time")?.getAttribute("datetime"), "2023-08-12T08:28:51.208Z")
  assert.equal(body.querySelector("#p_post_2 img")?.getAttribute("src"), "https://forum.example.org/reply.png")
  assert.match(body.textContent!, /Does anyone have an example\?[\s\S]*Here is a reply/)
})

test("keeps the topic picture in the post when it is already attached", async () => {
  const html = metadata + `<div class="crawler-post" id="post_1">
    <div class="post" itemprop="text"><a class="lightbox" href="${picture}"><img src="/thumbnail.png"></a></div>
  </div>`
  const body = parse((await extract({ url, html })).html).body
  assert.equal(body.querySelector(".forum-lead"), null)
  assert.equal(body.querySelector("#p_post_1 img")?.getAttribute("src"), "https://forum.example.org/thumbnail.png")
})
