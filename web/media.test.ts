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

test("prints an EPUB from elsewhere: package file in a folder, relative paths, SVG cover, loose HTML", async () => {
  const zip = new JSZip()
  zip.file("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile media-type="application/oebps-package+xml" full-path="OEBPS/content.opf"/></rootfiles></container>')
  zip.file("OEBPS/content.opf", `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Elsewhere</dc:title></metadata><manifest>
    <item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/><item id="blank" href="text/blank.xhtml" media-type="application/xhtml+xml"/>
    <item id="one" href="text/one%20first.xhtml" media-type="application/xhtml+xml"/><item id="two" href="text/two.xhtml" media-type="application/xhtml+xml"/>
    <item id="pic" href="images/pic.svg" media-type="image/svg+xml"/></manifest><spine><itemref idref="cover"/><itemref idref="blank"/><itemref idref="one"/><itemref idref="two"/></spine></package>`)
  zip.file("OEBPS/images/pic.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0H2V2Z"/></svg>')
  const xhtml = (body: string) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`
  zip.file("OEBPS/text/cover.xhtml", xhtml('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image width="2" height="2" xlink:href="../images/pic.svg"/></svg>'))
  zip.file("OEBPS/text/blank.xhtml", xhtml("<div> </div>"))
  zip.file("OEBPS/text/one first.xhtml", xhtml('<h1>One</h1><p id="p">First&nbsp;words <a href="two.xhtml#q">on</a></p><img src="../images/pic.svg" alt="">'))
  zip.file("OEBPS/text/two.xhtml", xhtml('<h1>Two<br/>parts</h1><p><i class="icon"/><img src="../images/pic.svg" alt="a &gt; b"/></p><p id="q">Last words</p>'))
  const doc = parse(await renderPrintHtml(await zip.generateAsync({ type: "arraybuffer" }), "a4"))
  assert.equal(doc.title, "Elsewhere")
  assert.equal(doc.querySelectorAll(".print-chapter").length, 3, "the blank page is left out")
  assert.equal(doc.querySelectorAll('img[src^="data:image/svg+xml;base64,"]').length, 3)
  assert.equal(doc.querySelector("#chapter-4 i #chapter-4-q, #chapter-4 #chapter-4-q i"), null, "an empty <i/> doesn't turn what follows italic")
  assert.equal(doc.querySelector(".print-contents li:last-child")?.textContent, "Two parts")
  assert.match(doc.querySelector("#chapter-3")?.textContent ?? "", /First\u00a0words/)
  assert.equal(doc.querySelector("#chapter-3 a")?.getAttribute("href"), "#chapter-4-q")
})

test("one article prints without a contents page or running title; tall pictures may use the page", async () => {
  const jpeg = (width: number, height: number) => {
    const bytes = new Uint8Array(24)
    bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3])
    return `data:image/jpeg;base64,${btoa(String.fromCharCode(...bytes))}`
  }
  const page = { url, images: { "https://example.org/wide.jpg": jpeg(1000, 800), "https://example.org/tall.jpg": jpeg(600, 1200) } }
  const article = { url, title: "Survey", author: "A. Writer", html: '<p>Words</p><figure><img src="https://example.org/wide.jpg"><figcaption>Station</figcaption></figure><figure><img src="https://example.org/tall.jpg"></figure>' }
  const { bytes } = await makeBook("Survey", [{ article, page }], undefined, undefined, { imagePreset: "original" } as never)
  const text = await renderPrintHtml(bytes, "letter")
  const doc = parse(text)
  assert.equal(doc.querySelector(".print-contents"), null)
  assert.equal(doc.querySelectorAll("h1").length, 1)
  assert.doesNotMatch(text, /@top-center/)
  assert.deepEqual(Array.from(doc.querySelectorAll("img"), image => image.classList.contains("print-tall")), [false, true])
  const chapter = await makeBook("The Whole Survey", [{ article, page }])
  assert.match(await renderPrintHtml(chapter.bytes, "letter"), /@top-center \{ content: "The Whole Survey"/, "a chapter names its book")
  assert.ok(!Array.from(doc.querySelectorAll("a"), link => link.textContent).includes("Source"), "the source is named once, at the top")
  assert.match(doc.querySelector(".post-meta")?.textContent ?? "", /Source:/)
})

test("links for screen readers past a promotion aren't part of the article", async () => {
  const words = "The survey found more snow than expected on every slope that the team measured this winter. ".repeat(6)
  const article = await extract({ url, html: `<title>Survey</title><article><h1>Survey</h1><p>${words}</p><figure><a href="#skip-1">skip past newsletter promotion</a><div><hr><p>Sign up to our weekly letter</p></div><p id="skip-1">after newsletter promotion</p></figure><p>${words}</p><p><a href="#n1">Skip Jones</a> agreed.</p><p id="n1">After the storm the slopes were closed.</p></article>` })
  assert.doesNotMatch(article.html, /newsletter|weekly letter/)
  assert.doesNotMatch(article.html, /<hr|<figure/)
  assert.match(article.html, /Skip Jones/)
  assert.match(article.html, /After the storm/)
})

test("the PDF's contents page is the book's own: nav page or NCX, chapters inside one file, parts nested", async () => {
  const xhtml = (body: string) => `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title/></head><body>${body}</body></html>`
  const nav = xhtml(`<nav epub:type="landmarks"><ol><li><a href="t/a.xhtml">Start</a></li></ol></nav><nav epub:type="toc"><ol><li><a href="t/a.xhtml">Part One</a>
    <ol><li><a href="t/a.xhtml#c1">I. Morning</a></li><li><a href="t/a.xhtml#c2">II. Noon</a></li></ol></li><li><a href="t/b.xhtml#lost">Part Two</a></li><li><a href="t/gone.xhtml">Gone</a></li></ol></nav>`)
  const ncx = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="1"><navLabel><text>Part One</text></navLabel><content src="t/a.xhtml"/>
    <navPoint id="2"><navLabel><text>I. Morning</text></navLabel><content src="t/a.xhtml#c1"/></navPoint><navPoint id="3"><navLabel><text>II. Noon</text></navLabel><content src="t/a.xhtml#c2"/></navPoint></navPoint>
    <navPoint id="4"><navLabel><text>Part Two</text></navLabel><content src="t/b.xhtml#lost"/></navPoint></navMap></ncx>`
  for (const [name, item, text] of [
    ["nav.xhtml", '<item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', nav],
    ["toc.ncx", '<item id="n" href="toc.ncx" media-type="application/x-dtbncx+xml"/>', ncx],
  ] as const) {
    const zip = new JSZip()
    zip.file("META-INF/container.xml", '<container><rootfiles><rootfile full-path="O/b.opf"/></rootfiles></container>')
    zip.file("O/b.opf", `<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest>${item}<item id="a" href="t/a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="t/b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`)
    zip.file("O/" + name, text)
    zip.file("O/t/a.xhtml", xhtml('<p id="c1">Early</p><p id="c2">Later</p>'))
    zip.file("O/t/b.xhtml", xhtml("<p>Last</p>"))
    const doc = parse(await renderPrintHtml(await zip.generateAsync({ type: "arraybuffer" }), "a4"))
    assert.deepEqual(Array.from(doc.querySelectorAll(".print-contents a"), a => `${a.textContent} ${a.getAttribute("href")}`),
      ["Part One #chapter-1", "I. Morning #chapter-1-c1", "II. Noon #chapter-1-c2", "Part Two #chapter-2"], name)
    assert.deepEqual(Array.from(doc.querySelectorAll(".print-contents ol ol a"), a => a.textContent), ["I. Morning", "II. Noon"], name)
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

test("uses explicit lazy sources while currentSrc still points to a thumbnail", () => {
  window.document.body.innerHTML = `<article>
    <img src="/thumb.jpg" data-src="/photo.jpg" alt="River">
    <picture><source srcset="/chart-thumb.jpg 1x, /chart-thumb-2x.jpg 2x"
      data-srcset="/chart.jpg 600w, /chart-large.jpg 1200w">
      <img src="/fallback-chart.jpg" alt="Water levels"></picture>
    <img src="/thumb.jpg" data-src="/fallback.jpg" alt="Bank">
  </article>`
  for (const [index, src] of ["/thumb.jpg", "/chart-thumb.jpg", "/already-loaded.jpg"].entries()) {
    Object.defineProperty(window.document.images[index], "currentSrc", { value: new URL(src, url).href })
  }
  const root = window.document.documentElement
  const clone = root.cloneNode(true) as HTMLElement
  prepareMedia(clone, url, root)
  assert.deepEqual(Array.from(clone.querySelectorAll("img"), img => [
    img.getAttribute("src"), img.getAttribute("data-dala-image-fallback"),
  ]), [
    ["https://example.org/photo.jpg", "https://example.org/thumb.jpg"],
    ["https://example.org/chart-large.jpg", "https://example.org/chart-thumb.jpg"],
    ["https://example.org/already-loaded.jpg", "https://example.org/fallback.jpg"],
  ])
})

test("recovers escaped noscript pictures and lazy backgrounds without duplicate images", () => {
  const doc = parse(`<article>
    <figure><a href="/river.jpg"><picture><img src="/blank.gif"></picture></a>
      <noscript>&lt;picture&gt;&lt;source srcset="/river-wide.jpg 1200w"&gt;
        &lt;img src="/river.jpg" alt="River"&gt;&lt;/picture&gt;</noscript>
      <figcaption>Upstream at dusk.</figcaption></figure>
    <figure data-bg="/bank.jpg"><div style="background-image: url('/bank.jpg')"
      aria-label="Riverbank"></div></figure>
    <div data-background-image="url('/gauge.jpg')" style="background-image: url('/placeholder.svg')"></div>
  </article>`)
  prepareMedia(doc, url)
  assert.deepEqual(Array.from(doc.querySelectorAll("article img"), img => img.getAttribute("src")), [
    "https://example.org/river-wide.jpg", "https://example.org/bank.jpg", "https://example.org/gauge.jpg",
  ])
  assert.equal(doc.querySelector("figure a img")?.getAttribute("alt"), "River")
  assert.equal(doc.querySelector("figcaption")?.textContent, "Upstream at dusk.")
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

test("uses a publisher-confirmed cover once when the article lacks a lead image", async () => {
  const head = '<title>Spring</title><meta property="og:image" content="/rivers.jpg"><meta name="twitter:image" content="/rivers.jpg">'
  const html = head + '<article><p>' + paragraph.repeat(3) + '</p></article>'
  const cover = await extract({url,html})
  assert.deepEqual(Array.from(parse(cover.html).images, img=>img.getAttribute("src")), ["https://example.org/rivers.jpg"])
  const logo = await extract({url,html:html.replaceAll("rivers.jpg","logo.jpg")})
  assert.equal(parse(logo.html).images.length,0)
})

test("keeps Cloudflare's two decorative inline previews with their real media", () => {
  const body = parse(`<div><img class="pt-image-placeholder-media" src="/one">
    <img class="pt-image-placeholder" alt="" aria-hidden="true" src="data:image/bmp;base64,Qk0="></div>
    <div><img class="pt-portable-image-placeholder" alt="" src="data:image/svg+xml,%3Csvg%2F%3E">
    <img class="pt-portable-image-media" src="/two"></div>`)
  prepareMedia(body,"https://blog.cloudflare.com/example/")
  assert.equal(body.images.length,4)
  assert.equal(body.images[1].getAttribute("src"),"data:image/bmp;base64,Qk0=")
  assert.equal(body.images[2].getAttribute("src"),"data:image/svg+xml,%3Csvg%2F%3E")
})

test("the editorial cover belongs to the OPF without repeating it in the chapter",async()=>{
  const picture="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
  const article={url,title:"A photo",html:'<p><img src="/photo.png"></p>',coverUrl:url+"/cover.png"}
  const page={url,images:{[article.coverUrl]:picture,"https://example.org/photo.png":picture}}
  const result=await makeBook(article.title,[{page,article}])
  const zip=await JSZip.loadAsync(result.bytes)
  assert.match(await zip.file("book.opf")!.async("text"),/properties="cover-image"/)
  assert.equal((await zip.file("c0.xhtml")!.async("text")).match(/<img /g)?.length,1)
})
