import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import JSZip from "jszip"
import { extract } from "./extract.ts"
import { makeBook } from "./epub.ts"
import { optimizeImage, prepareMedia } from "./media.ts"
import { renderPrintHtml } from "./output.ts"

const url = "https://example.org/article"
const { window } = new JSDOM("", { url })
Object.assign(globalThis, {
  window, document: window.document, DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer,
})
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html")
const paragraph = "The field team walks along the river every spring. They record the level and clarity of the water as well as the condition of the trail. These photographs and diagrams appear between passages of the survey report."

test("No images skips fetching and preserves captions without omission warnings", async () => {
  const article = {
    url, title: "Survey",
    html: '<figure><img src="/picture.jpg"><figcaption>Survey station.</figcaption></figure>',
  }
  let requests = 0
  const { bytes, missing, missingByChapter } = await makeBook("Survey", [{ article, page: { url } }], async () => {
    requests++
    return new Response(null, { status: 404 })
  }, undefined, { noImages: true })
  const zip = await JSZip.loadAsync(bytes)
  const chapter = parse(await zip.file("c0.xhtml")!.async("string"))
  assert.equal(requests, 0)
  assert.equal(missing, 0)
  assert.deepEqual(missingByChapter, [0])
  assert.equal(chapter.images.length, 0)
  assert.equal(chapter.querySelector("figcaption")?.textContent, "Survey station.")
})

test("builds a print document with the selected paper size and embedded images", async () => {
  const src = "https://example.org/diagram.svg"
  const image = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0H20V20Z"/></svg>',
  )
  const page = { url, images: { [src]: image } }
  const first = { url, title: "Survey", html: `<p id="start"><a href="#image">Diagram:</a></p><img id="image" src="${src}">` }
  const second = { url, title: "Notes", html: '<p id="start">Another chapter</p>' }
  const { bytes } = await makeBook("Survey", [{ article: first, page }, { article: second, page }])
  for (const [size, rule] of [["letter", "letter"], ["a4", "A4"], ["ereader", "90mm 120mm"]] as const) {
    const doc = parse(await renderPrintHtml(bytes, size))
    assert.equal(doc.title, "Survey")
    assert.ok(doc.querySelector("style")?.textContent?.includes(`@page { size:${rule}`))
    assert.deepEqual(Array.from(doc.querySelectorAll(".print-chapter h1"), heading => heading.textContent), ["Survey", "Notes"])
    assert.equal(doc.querySelector("#chapter-1-start a")?.getAttribute("href"), "#chapter-1-image")
    assert.match(doc.querySelector("img")?.getAttribute("src") ?? "", /^data:image\/svg\+xml;base64,/)
    assert.ok(doc.getElementById("chapter-2-start"))
  }
})

test("extracts lazy and responsive pictures, offscreen gallery slides, backgrounds and inline SVG", async () => {
  const article = await extract({ url, html: `<title>Field survey</title><article>
    <p>${paragraph}</p>
    <figure><picture><source media="(max-width: 550px)" srcset="/phone.jpg">
      <source type="image/webp" data-srcset="/small.webp 480w, /large.webp 1200w">
      <img loading="lazy" src="/placeholder.gif" data-src="/fallback.jpg"></picture>
      <figcaption>Gauge from the bank.</figcaption></figure>
    <p>${paragraph}</p>
    <div class="carousel"><div><figure><img data-original="/first.jpg"></figure></div>
      <div hidden aria-hidden="true" style="display:none"><figure>
        <img src="/second.jpg" loading="lazy"><figcaption>Further upstream.</figcaption>
      </figure></div></div>
    <p>${paragraph}</p>
    <figure><div style="background: center / cover url('/field.jpg')"></div><figcaption>The open field.</figcaption></figure>
    <figure><svg viewBox="0 0 200 100"><title>Map</title><path d="M1 1L2 2"/></svg></figure>
    <p>${paragraph}</p></article>` })
  const body = parse(article.html)
  assert.deepEqual(Array.from(body.images, img => img.getAttribute("src")?.split(",")[0]), [
    "https://example.org/large.webp", "https://example.org/first.jpg", "https://example.org/second.jpg",
    "https://example.org/field.jpg", "data:image/svg+xml",
  ])
  assert.deepEqual(Array.from(body.querySelectorAll("figcaption"), el => el.textContent), [
    "Gauge from the bank.", "Further upstream.", "The open field.",
  ])
})

test("normalizes the live picture selection and stylesheet background in a single capture", () => {
  window.document.head.innerHTML = '<style>.photo { background-image: url("/cover.jpg") }</style>'
  window.document.body.innerHTML = '<article><div class="photo" aria-label="Cover"></div><picture><source srcset="/wide.jpg"><img src="/fallback.jpg"></picture></article>'
  Object.defineProperty(window.document.images[0], "currentSrc", { value: "https://example.org/rendered.jpg" })
  const root = window.document.documentElement
  const clone = root.cloneNode(true) as HTMLElement
  // The generated bookmarklet evaluates this serialized function without module imports.
  const prepare = new Function(`return (${prepareMedia.toString()})`)() as typeof prepareMedia
  prepare(clone, url, root)
  assert.deepEqual(Array.from(clone.querySelectorAll("img"), img => img.getAttribute("src")), [
    "https://example.org/cover.jpg", "https://example.org/rendered.jpg",
  ])
})

test("packages sanitized SVG and reports individual chapter omissions in the EPUB", async () => {
  const remote = "https://example.org/diagram.svg"
  const page = { url, images: { [remote]: "data:image/svg+xml;base64," + btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" onload="alert(1)"><title>Map</title>' +
    '<path d="M1 1L2 2" fill="url(https://unrelated.example/paint)"/><script>alert(1)</script>' +
    '<image href="https://unrelated.example/img"/></svg>',
  ) } }
  const first = { url, title: "First", html: `<figure><img src="${remote}"><figcaption>Map of the site.</figcaption></figure>
    <figure><img src="/absent.jpg" alt="River"><figcaption>Low water.</figcaption></figure>` }
  const second = { url, title: "Second", html: "<p>Page two</p>" }
  const { bytes, missing, missingByChapter } = await makeBook("Survey", [{ article: first, page }, { article: second, page }])
  assert.equal(missing, 1)
  assert.deepEqual(missingByChapter, [1, 0])
  const zip = await JSZip.loadAsync(bytes)
  assert.match(await zip.file("book.opf")!.async("text"), /media-type="image\/svg\+xml"/)
  const svg = await zip.file("img0.svg")!.async("text")
  assert.match(svg, /<path/)
  assert.doesNotMatch(svg, /<script|onload=|unrelated\.example/)
  const chapter = await zip.file("c0.xhtml")!.async("text")
  assert.match(chapter, /<img src="img0\.svg"/)
  assert.match(chapter, /River<figcaption>Low water\.<\/figcaption>/)
  assert.match(chapter, /1 image was left out/)
  assert.doesNotMatch(await zip.file("c1.xhtml")!.async("text"), /left out/)
})

test("keeps the main gallery when Readability only selects an introduction", async () => {
  const description = Array.from({ length: 8 }, () => `<p>${paragraph}</p>`).join("")
  const photos = Array.from({ length: 6 }, (_, index) =>
    `<figure><img src="/survey-${index}.jpg"><figcaption>Location ${index}.</figcaption></figure>`).join("")
  const article = await extract({
    url,
    html: `<title>Spring in photos</title><main><div class="article-content">${description}</div>${photos}</main>`,
  })
  assert.equal(parse(article.html).images.length, 6)
})

test("embeds an inline vector and recognizes an SVG response with a generic media type", async () => {
  const article = await extract({
    url,
    html: '<title>Maps</title><article><figure><svg viewBox="0 0 120 120"><circle r="12"/></svg></figure>' +
      '<figure><img src="/diagram"></figure></article>',
  })
  const { bytes, missing } = await makeBook("Maps", [{ article, page: { url } }], async () =>
    new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle r="10"/></svg>',
      { headers: { "content-type": "application/octet-stream" } }),
  )
  assert.equal(missing, 0)
  const zip = await JSZip.loadAsync(bytes)
  assert.equal(zip.file(/\.svg$/).length, 2)
})

test("restores a visible editorial cover omitted by Readability without adding a social-only preview", async () => {
  const body = `<div class="article-content">${Array.from({ length: 8 }, () => `<p>${paragraph}</p>`).join("")}</div>`
  const html = '<title>Field survey</title><meta property="og:image" content="/covered.jpg?size=1200">'
  const withCover = await extract({
    url, html: html + `<main><header><img src="/covered.jpg?size=800" alt="Survey cover"></header>${body}</main>`,
  })
  assert.equal(parse(withCover.html).images.length, 1)
  assert.match(withCover.html, /alt="Survey cover"/)
  const metadataOnly = await extract({ url, html: html + `<main>${body}</main>` })
  assert.equal(parse(metadataOnly.html).images.length, 0)
})

test("uses the ordinary image when a selected responsive resource fails", async () => {
  const article = await extract({
    url, html: '<title>Survey</title><article><picture><source srcset="/selected.webp"><img src="/default.png"></picture></article>',
  })
  const requests: string[] = []
  const { bytes, missing } = await makeBook("Survey", [{ article, page: { url } }], async source => {
    requests.push(source)
    return source.endsWith("default.png")
      ? new Response(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), { headers: { "content-type": "image/png" } })
      : new Response(null, { status: 404 })
  })
  assert.deepEqual(requests, ["https://example.org/selected.webp", "https://example.org/default.png"])
  assert.equal(missing, 0)
  const zip = await JSZip.loadAsync(bytes)
  assert.doesNotMatch(await zip.file("c0.xhtml")!.async("text"), /data-dala-image-fallback/)
})

test("does not turn a photo's sharing controls and site logo into illustrations", () => {
  const doc=parse(`<figure><img src="/original.jpg"><figcaption>First light</figcaption>
    <div class="crayon-tools"><span class="crayon-button-icon" style="background-image:url(/controls.png)"></span></div>
    <button><svg width="90" height="90"><title>Share</title></svg></button>
    <svg width="18" height="18"><title>More</title></svg>
    <a class="playground-logo"><svg viewBox="0 0 200 300"><path/></svg></a>
    <svg class="icon" viewBox="0 0 50 50"><title>Save</title></svg>
    <svg viewBox="0 0 500 200"><title>Diagram</title><path/></svg>
    </figure>`)
  prepareMedia(doc,url)
  assert.equal(doc.images.length,2)
  assert.equal(doc.images[1].alt,"Diagram")
})

test("base64 photos preserve arbitrary binary bytes during EPUB assembly", async () => {
  const binary = Array.from({length:256}, (_,i)=>String.fromCharCode(i)).join("").repeat(256)
  const page = {url,images:{[url]:"data:image/jpeg;base64,"+btoa(binary)}}
  const article = {url,title:"Photo",html:'<img src="'+url+'">'}
  const book = await makeBook("Photo", [{article,page}])
  const zip = await JSZip.loadAsync(book.bytes)
  assert.deepEqual(await zip.file("img0.jpeg")!.async("uint8array"), new Uint8Array(Buffer.from(binary,"latin1")))
})

test("balanced compresses large PNG photos but keeps small PNG diagrams and full-size originals", async t => {
  const context = {drawImage() {}}
  t.mock.method(window.HTMLCanvasElement.prototype, "getContext", () => context)
  t.mock.method(window.HTMLCanvasElement.prototype, "toBlob", (done: BlobCallback, type: string) => {
    done(new Blob(["encoded"], {type}))
  })
  const bitmap = {width: 900, height: 800, close() {}}
  const previous = globalThis.createImageBitmap
  globalThis.createImageBitmap = async () => bitmap
  try {
    const photo = {type: "image/png", extension: "png", bytes: new Uint8Array(400000)}
    const diagram = {...photo, bytes: new Uint8Array(500)}
    assert.equal((await optimizeImage(photo, {imagePreset:"balanced"})).type, "image/webp")
    assert.equal(await optimizeImage(diagram, {imagePreset:"balanced"}), diagram)
    assert.equal(await optimizeImage(photo, {imagePreset:"full"}), photo)
  } finally {
    globalThis.createImageBitmap = previous
  }
})
