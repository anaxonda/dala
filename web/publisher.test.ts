import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { publisherBody } from "./drivers/publisher.ts"
import { extract } from "./extract.ts"
import { createWorkerDom } from "./worker-dom.ts"

const { window } = new JSDOM("")
const nasa = "https://science.nasa.gov/asset/webb/deep-field/"
const wordpress = "https://wordpress.com/blog/2012/07/12/carousel/"
const nasaHtml = `<title>Webb’s Deep Field - NASA Science</title>
  <main><article class="type-stma"><div class="entry-content">
    <div class="wp-block-nasa-blocks-secondary-navigation"><div>Explore Webb Science</div>
      <nav><a href="/missions">Mission menu</a></nav></div>
    <div class="wp-block-nasa-blocks-article-intro"><p>1 min read</p><h1>Webb’s Deep Field</h1></div>
    <div class="stma-image-wrapper"><img src="/deep-field.png" alt="Distant galaxies"></div>
    <div class="stma-custom-fields-wrapper">
      <p>The cluster magnifies galaxies behind it.</p>
      <details class="stma-extended-description" id="image-description">
        <summary>Extended Description and Image Alt Text</summary>
        <h3>Extended Description</h3><p>Gravitational lensing produces long orange arcs.</p>
      </details>
      <h2>About the Object</h2><p>Constellation Volans</p>
      <div><span class="stma-tooltip-title">Position</span><span class="stma-tooltip-body">Right ascension</span></div>
      <h3>Downloads</h3><a href="/print.tif">Full resolution</a>
    </div>
    <div class="stma-color-info-wrapper">
      <img src="/compass.png"><h2>Compass and Scale</h2><p>Orientation on the sky</p>
    </div>
    <div class="wp-block-nasa-blocks-credits-and-details"><section><div>
      <div><div><h2>Share</h2><div><ul class="social-icons"><li><img src="/icon.svg"></li></ul></div></div></div>
      <div><h2>Details</h2><p>Image Credit NASA and ESA</p></div>
    </div></section></div>
  </div></article></main>`

const wordpressHtml = `<title>Carousel – WordPress.com Blog</title><meta property="og:title" content="Carousel">
  <article class="post">
    <header class="wpblog-page-title-header"><h1 class="entry-title">Carousel</h1><p>Updated October 27</p></header>
    <section><article class="wpblog-post-hero">
      <figure class="wpblog-post-hero__image"><img src="/cover.png"></figure>
      <div class="wpblog-post-hero__meta-data">
        <div class="wpblog-post-hero__author-info-row">
          <img src="/avatar.jpg"><a href="/blog/author/matt/">Matt</a>
        </div>
        <div class="wpblog-post-hero__related-reading"><h2>Related reading</h2><p>Another story</p></div>
      </div>
    </article></section>
    <div class="post-content entrytext"><div id="wpblog-post-body">
      <p>Here are examples from the photo carousel.</p>
      <div class="gallery"><figure><img src="/gallery.jpg"><figcaption>A travel photo.</figcaption></figure></div>
      <p>The carousel is now available in Jetpack.</p>
      <div class="sharedaddy">Share this post</div>
    </div></div>
  </article>
  <ol class="commentlist"><li class="comment"><div class="comment-author"><cite>Reader</cite></div>
    <div class="contenttext"><p>Thank you for the gallery.</p></div></li></ol>`

for (const mode of ["window", "worker"] as const) {
  test(`${mode} keeps NASA's extended description and images in place`, async () => {
    Object.assign(globalThis, mode === "window" ? { window, DOMParser: window.DOMParser } :
      { window: undefined, DOMParser: createWorkerDom().DOMParser })
    for (const generator of ["", '<meta name="generator" content="WordPress 7.0">']) {
      const article = await extract({ url: nasa, html: nasaHtml + generator })
      const body = new window.DOMParser().parseFromString(article.html, "text/html").body
      assert.equal(body.querySelector("#image-description h2")?.textContent, "Extended Description and Image Alt Text")
      assert.equal(body.querySelector("details, nav, h1"), null)
      assert.deepEqual(Array.from(body.querySelectorAll("img"), image => image.src), [
        "https://science.nasa.gov/deep-field.png", "https://science.nasa.gov/compass.png",
      ])
      assert.match(body.textContent!, /Position Right ascension/)
      assert.match(body.textContent!, /1 min read[\s\S]*long orange arcs[\s\S]*Constellation Volans[\s\S]*Full resolution[\s\S]*Compass and Scale[\s\S]*Image Credit NASA and ESA/)
      assert.doesNotMatch(body.textContent!, /Explore Webb Science|Mission menu|Share/)
    }
  })

  test(`${mode} keeps the WordPress hero, gallery and authentic discussion`, async () => {
    Object.assign(globalThis, mode === "window" ? { window, DOMParser: window.DOMParser } :
      { window: undefined, DOMParser: createWorkerDom().DOMParser })
    const article = await extract({ url: wordpress, html: wordpressHtml })
    const body = new window.DOMParser().parseFromString(article.html, "text/html").body
    assert.equal(article.discussionLayout, "siblings")
    assert.deepEqual(Array.from(body.querySelectorAll("img"), image => image.src), [
      "https://wordpress.com/cover.png", "https://wordpress.com/avatar.jpg", "https://wordpress.com/gallery.jpg",
    ])
    assert.match(body.textContent!, /Updated October 27[\s\S]*Matt[\s\S]*Here are examples[\s\S]*A travel photo[\s\S]*available in Jetpack/)
    assert.match(body.querySelector(".comments")?.textContent ?? "", /Reader[\s\S]*Thank you for the gallery/)
    assert.doesNotMatch(body.textContent!, /Related reading|Another story|Share this post/)
  })
}

test("publisher rules require a matching host, article path and template", () => {
  const parse = (html: string) => new window.DOMParser().parseFromString(html, "text/html")
  assert.equal(publisherBody(parse(nasaHtml), "https://example.com/asset/webb/deep-field/"), undefined)
  assert.equal(publisherBody(parse(nasaHtml), "https://science.nasa.gov/mission/webb/"), undefined)
  assert.equal(publisherBody(parse("<p>Unavailable</p>"), nasa), undefined)
  assert.equal(publisherBody(parse("<article><p>Another WordPress post</p></article>"), wordpress), undefined)
})
