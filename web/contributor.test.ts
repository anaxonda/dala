import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { takeContributors, restoreContributors } from "./drivers/contributor.ts"
import { prepareMedia } from "./media.ts"
import { createWorkerDom } from "./worker-dom.ts"

const { window } = new JSDOM("")
const parsers = [window.DOMParser, createWorkerDom().DOMParser]
const story = "<p>The first five images from the telescope are ready.</p>"

for (const Parser of parsers) {
  const parse = (html: string): Document => new Parser().parseFromString(html, "text/html") as Document

  test(`preserves one Ars contributor profile and credited role (${Parser.name})`, () => {
    const url = "https://arstechnica.com/science/story/"
    const source = parse(`<article>${story}<aside class="author-mini-bio">
      <a href="/author/riley/"><img src="/riley.jpg" alt="Photo of Riley Smith"></a>
      <div><a href="/author/riley/">Riley Smith</a> <span>Science Editor</span></div>
      <div><a href="/author/riley/">Riley Smith</a> <span>Science Editor</span></div>
      <div itemprop="description">Riley covers space and astronomy.</div>
    </aside></article>`)
    const contributors = takeContributors(source, url)
    const body = parse(source.body.innerHTML)
    restoreContributors(body, url, contributors)
    assert.equal(body.querySelectorAll("img").length, 1)
    assert.equal(body.querySelectorAll("img")[0].getAttribute("src"), "https://arstechnica.com/riley.jpg")
    assert.equal(body.body.textContent!.match(/Science Editor/g)?.length, 1)
    assert.match(body.body.textContent!, /Riley covers space and astronomy/)
  })

  test(`restores only Cloudflare byline portraits (${Parser.name})`, () => {
    const url = "https://blog.cloudflare.com/story/"
    const source = parse(`<article><header><div>
      <div class="avatar-stack" aria-hidden="true">
        <a data-byline-avatar href="/author/pat/">
          <img src="/photo.jpg?w=64" srcset="/photo.jpg?w=64 64w, /photo.jpg?w=128 128w" alt="Pat Lee">
        </a>
        <a data-byline-avatar href="/author/lee/"><img src="/placeholder__brand.png"></a>
        <a data-byline-avatar href="/author/alex/"><img src="/tracking.gif" width="1" height="1"></a>
      </div>
      <p><a data-byline-author href="/author/pat/">Pat Lee</a>
      <a data-byline-author href="/author/lee/">Lee Park</a>
      <a data-byline-author href="/author/alex/">Alex Yu</a></p>
    </div></header>${story}
      <aside class="post-extras"><img src="/staff.jpg"></aside>
    </article>`)
    prepareMedia(source, url)
    const contributors = takeContributors(source, url)
    const body = parse(`<p>Pat Lee · 8 minute read</p>${story}`)
    restoreContributors(body, url, contributors)
    assert.equal(body.querySelectorAll("img").length, 1)
    assert.equal(body.querySelectorAll("img")[0].getAttribute("src"), `${new URL("/photo.jpg?w=128", url)}`)
    assert.equal(body.body.textContent!.match(/Pat Lee/g)?.length, 1)
  })

  test(`preserves the New Yorker portrait by the byline and biography after the story (${Parser.name})`, () => {
    const url = "https://www.newyorker.com/magazine/story"
    const source = parse(`<main>
      <header class="content-header">
        <span class="ContentHeaderContributorImage-example"><picture><img src="/jordan.jpg" alt=""></picture></span>
        <a class="byline__name-link" href="https://www.newyorker.com/contributors/jordan">Jordan Lee</a>
      </header>
      <article>${story}</article>
      <div class="contributors"><div data-testid="contributor-bio-wrapper">
        <img src="/jordan.jpg" alt="">
        <div class="ContributorBioBio-example"><a href="https://www.newyorker.com/contributors/jordan">Jordan Lee</a> covers science.</div>
      </div></div>
    </main>`)
    prepareMedia(source, url)
    const contributors = takeContributors(source, url)
    const body = parse(story)
    restoreContributors(body, url, contributors)
    assert.equal(body.querySelectorAll("img").length, 1)
    assert.equal(body.querySelectorAll("img")[0].getAttribute("alt"), "Photo of Jordan Lee")
    assert.match(body.body.textContent!, /Jordan Lee.*telescope.*Jordan Lee covers science/)
    assert.equal(body.querySelector("a")?.getAttribute("href"), "https://www.newyorker.com/contributors/jordan")

    const existing = parse(`<p>Jordan Lee</p><img src="/jordan.jpg">${story}<p>Jordan Lee covers science.</p>`)
    restoreContributors(existing, url, contributors)
    assert.equal(existing.querySelectorAll("img").length, 1)
    assert.equal(existing.body.textContent!.match(/covers science/g)?.length, 1)
  })
}
