import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import JSZip from "jszip"
import { makeBook } from "./epub.ts"
import { extract } from "./extract.ts"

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

test("packages the Substack byline portrait with the API body while omitting engagement images", async () => {
  const html = `<meta name="substack:post_id" content="42"><article>${header}
    <div class="dt-post-body"><div class="body markup"><p>Rendered post.</p></div></div>
    <div class="post-reactions"><img src="/reader.png" alt="A reader's avatar">10 Likes</div>
  </article><div class="comments-section"><img src="/commenter.png" alt="A commenter's avatar"></div>`
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAK4B9q8AAAAASUVORK5CYII="
  const page = {
    url,
    html,
    responses: {
      "https://letters.example.org/api/v1/posts/post": JSON.stringify({ body_html: "<p>API post.</p>" }),
    },
    images: { "https://letters.example.org/author-2x.png": png },
  }

  const article = await extract(page, undefined, { noComments: true })
  const { bytes, missing } = await makeBook("A field report", [{ article, page }])
  assert.equal(missing, 0)
  const zip = await JSZip.loadAsync(bytes)
  const chapter = new DOMParser().parseFromString(await zip.file("c0.xhtml")!.async("text"), "text/html")
  assert.equal(chapter.images.length, 1)
  assert.equal(chapter.images[0].alt, "The Writer's avatar")
  assert.ok(zip.file(chapter.images[0].getAttribute("src")!))
  assert.equal(chapter.querySelector(".post-byline")?.textContent?.trim(), "The Writer · Jan 10, 2023")
  assert.match(chapter.body.textContent ?? "", /Notes from the river.*The Writer.*API post\./s)
  assert.doesNotMatch(chapter.body.textContent ?? "", /Rendered post|10 Likes/)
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
