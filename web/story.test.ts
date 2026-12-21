import assert from "node:assert/strict"
import { test } from "node:test"
import { JSDOM } from "jsdom"
import { extract } from "./extract.ts"
import { plainText } from "./drivers/shared.ts"

const dom = new JSDOM()
Object.assign(globalThis, { window: dom.window, DOMParser: dom.window.DOMParser })

async function read(url: string, html: string) {
  return new DOMParser().parseFromString((await extract({ url, html })).html, "text/html")
}

test("keeps each visible New Yorker story section with its inline cartoon and lead", async () => {
  const body = await read("https://www.newyorker.com/magazine/story", `
    <title>River study</title><article>
      <header><h1>Reading the River</h1><div class="lead-asset">
        <figure><img src="/lead.jpg" alt="River"><div class="caption__text">River at dawn</div></figure>
      </div></header>
      <div data-testid="ArticlePageChunks">
        <div data-testid="BodyWrapper"><p>Opening observation.</p></div>
        <div data-testid="BodyWrapper"><p>Independent second section.</p>
          <figure class="asset-embed"><img src="/cartoon.jpg" alt="Bridge cartoon">
            <div class="caption__text">Bridge caption</div><div class="caption__credit">Cartoon by River Desk</div>
            <div class="shopping-alert"><p>Link copied</p></div>
          </figure>
        </div>
        <div hidden><div data-testid="BodyWrapper"><p>Hidden section.</p></div></div>
      </div>
      <aside data-testid="PaywallInlineBarrierWrapper"></aside>
      <article><p>Unrelated recommendation.</p></article>
    </article>`)
  assert.match(plainText(body.body), /Reading the River.*River at dawn.*Opening observation.*Independent second section.*Bridge caption Cartoon by River Desk/)
  assert.deepEqual([...body.images].map(image => image.getAttribute("src")),
    ["https://www.newyorker.com/lead.jpg", "https://www.newyorker.com/cartoon.jpg"])
  assert.doesNotMatch(plainText(body.body), /Hidden section|Unrelated recommendation|Link copied/)
})

test("keeps the public preview when the publisher rendered an active inline barrier", async () => {
  const body = await read("https://www.newyorker.com/magazine/story", `
    <title>River study</title><article><header><h1>River study</h1></header>
      <div data-testid="ArticlePageChunks">
        <div data-testid="BodyWrapper"><p>Public preview.</p><p class="paywall">Restricted paragraph.</p></div>
        <div data-testid="BodyWrapper"><p>Restricted later section.</p></div>
      </div>
      <aside data-testid="PaywallInlineBarrierWrapper"><form>Subscribe to continue</form></aside>
    </article>`)
  assert.match(plainText(body.body), /Public preview/)
  assert.doesNotMatch(plainText(body.body), /Restricted paragraph|Restricted later section/)
})

test("keeps the Guardian's captured inline card together with the article's figures", async () => {
  const body = await read("https://www.theguardian.com/science/story", `
    <article><h1>River study</h1>
      <div data-gu-name="media">
        <figure><img src="/lead.jpg"><figcaption>Lead credit</figcaption><figcaption>Lead credit</figcaption></figure>
      </div>
      <div data-gu-name="standfirst"><p>River study summary.</p></div>
      <div data-gu-name="body"><div class="article-body-viewer-selector">
        <p>Opening paragraph.</p>
        <figure data-spacefinder-role="richLink"><gu-island name="RichLinkComponent">
          <a href="/second"><img src="/second.jpg" alt="Related river photo">Follow-up reporting</a>
        </gu-island></figure>
        <figure data-spacefinder-role="richLink"><gu-island name="RichLinkComponent" props='{"other":"fake.jpg"}'></gu-island></figure>
        <p>Closing paragraph.</p>
      </div></div>
    </article>`)
  assert.match(plainText(body.body), /River study summary.*Lead credit.*Opening paragraph.*Follow-up reporting.*Closing paragraph/)
  assert.deepEqual([...body.images].map(image => image.getAttribute("src")),
    ["https://www.theguardian.com/lead.jpg", "https://www.theguardian.com/second.jpg"])
  assert.equal(body.querySelectorAll("figcaption").length, 1)
  assert.equal(body.querySelectorAll("figure").length, 2)
})

test("keeps Ars lead and listing credits without duplicating its images", async () => {
  const body = await read("https://arstechnica.com/science/story", `
    <article><header><h1>River study</h1><p>River study summary.</p>
      <div class="ars-lightbox-item"><img class="intro-image" src="/lead.jpg">
        <div class="pswp-caption-content"><div class="caption-content">Credit: <a href="/desk">River Desk</a></div></div>
      </div>
    </header>
    <div class="post-content"><p>Opening paragraph.</p></div>
    <div class="post-content"><p>Closing paragraph.</p></div>
    <div class="listing-credit"><p>Listing image: River Laboratory</p></div>
    </article>`)
  assert.match(plainText(body.body), /River study summary.*Credit: River Desk.*Opening paragraph.*Closing paragraph.*Listing image: River Laboratory/)
  assert.equal(body.querySelectorAll("img").length, 1)
  assert.equal(body.querySelector("figcaption a")?.getAttribute("href"), "https://arstechnica.com/desk")
})

test("keeps the Aeon subtitle and uses one rendition of the editorial lead", async () => {
  const paragraph = "<p>River surveys record the depth and current of a stream over an entire season. These measurements show how changing weather affects the flow of water.</p>"
  const body = await read("https://aeon.co/essays/story", `
    <title>River study</title><meta name="description" content="An essay about rivers">
    <meta property="og:image" content="/photo.jpg?width=1200"><meta name="twitter:image" content="/photo.jpg?width=1200">
    <main><div><img alt="River" src="/photo.jpg?width=800"><h1>River study</h1><h2>An essay about rivers</h2></div>
    <div id="article-content">${paragraph.repeat(12)}</div></main>`)
  assert.match(plainText(body.body), /An essay about rivers.*River surveys/)
  assert.equal(body.querySelectorAll("img").length, 1)
})

test("keeps Cloudflare alternate editions before the story", async () => {
  const doc = await read("https://blog.cloudflare.com/story/", `
    <title>Cache policy</title><article><header><h1>Cache policy</h1>
    <p>Copy link</p><p>This post is also available in <a href="/fr/story/">French</a>.</p></header>
    <p>${"Our measurements show a change in response times. ".repeat(12)}</p></article>`)
  const lead = doc.querySelector('a[href="https://blog.cloudflare.com/fr/story/"]')
  assert.ok(lead)
  assert.match(plainText(doc.body), /also available in French.*Our measurements/)
  assert.equal(plainText(doc.body).match(/also available/g)?.length, 1)
})

test("keeps the Ars time and author role once without the controls",async()=>{
  const doc=await read("https://arstechnica.com/science/story",`
    <article><header><time data-mode="dateTime">Jul 13, 2022 7:30 AM</time><button>Text size</button></header>
    <div class="post-content"><p>First section.</p></div><div class="post-content"><p>Second section.</p></div>
    <div class="author-mini-bio"><a href="/author/test/">A. Writer</a><span class="italic">Senior Science Editor</span></div></article>`)
  assert.match(plainText(doc.body),/7:30 AM.*First section.*Second section.*Senior Science Editor/)
  assert.doesNotMatch(plainText(doc.body),/Text size/)
})
