import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { wikipediaBody } from "./drivers/wikipedia.ts"
import { extract } from "./extract.ts"

const { window } = new JSDOM("")
Object.assign(globalThis, { window, DOMParser: window.DOMParser })
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html")

test("preserves Wikipedia's references and related article resources in place", async () => {
  const html = `<title>History of books - Wikipedia</title>
    <div id="siteNotice"><img src="/donate-banner.jpg">Support Wikipedia</div>
    <main><nav><p>Reader tools</p><img src="/site-logo.jpg"></nav>
      <div id="bodyContent">
        <div class="mw-indicators"><div class="mw-indicator"><div class="mw-parser-output">
          <a href="/wiki/Wikipedia:Featured_articles"><img src="/featured.png" alt="Featured article"></a>
        </div></div></div>
        <div id="mw-content-text">
          <div class="mw-parser-output">
            <div id="toc">Contents</div>
            <p>History of books examines writing systems.</p>
            <figure><img src="/manuscript.jpg" alt=""><figcaption>A manuscript.</figcaption></figure>
            <div class="mw-heading"><h2 id="References">References</h2>
              <span class="mw-editsection">edit source</span></div>
            <ol><li id="cite_note-1">A history of literature.</li></ol>
            <h2 id="External_links">External links</h2>
            <div class="sistersitebox"><img src="/commons.png" alt="Wikimedia Commons logo">
              <a href="https://commons.wikimedia.org/wiki/Books">Books in Commons</a>
            </div>
            <div class="navbox"><table><tr><th>Books and publishing</th><td><img src="/book-icon.png"></td></tr></table></div>
            <div class="portal-bar"><img src="/portal.png">Literature portal</div>
            <div class="frb-dialog"><img src="/fundraiser.jpg">Make a donation</div>
          </div>
          <img src="/wiki/Special:CentralAutoLogin/start">
        </div>
        <div id="catlinks">Hidden categories</div>
      </div>
    </main>`
  const base = "https://en.wikipedia.org"
  const article = await extract({ url: base + "/wiki/History_of_the_book", html })
  const body = parse(article.html).body
  assert.deepEqual(Array.from(body.querySelectorAll("img"), image => image.src), [
    base + "/featured.png", base + "/manuscript.jpg", base + "/commons.png",
    base + "/book-icon.png", base + "/portal.png",
  ])
  assert.equal(body.querySelector("#cite_note-1")?.textContent, "A history of literature.")
  assert.match(body.textContent!, /References[\s\S]*External links[\s\S]*Books in Commons[\s\S]*Books and publishing[\s\S]*Literature portal/)
  assert.doesNotMatch(body.textContent!, /edit source|Reader tools|Support Wikipedia|Make a donation|Hidden categories|Contents/)
})

test("keeps Parsoid sections and creates no Wikipedia extraction on other hosts", async () => {
  const html = `<title>Drainage basin</title><body class="mw-parser-output parsoid-body">
    <section data-mw-section-id="0"><p>A drainage basin collects precipitation.</p></section>
    <section data-mw-section-id="1"><h2 id="Watershed">Watershed</h2>
      <p><a class="mw-selflink-fragment" href="./Drainage_basin#cite_note-1">1</a></p></section>
    <section data-mw-section-id="2"><h2>References</h2><ol><li id="cite_note-1">A field guide.</li></ol>
      <div class="boilerplate metadata" id="stub"><img src="//upload.wikimedia.org/geography.png">Geography stub</div>
    </section>
  </body>`
  const article = await extract({ url: "https://simple.wikipedia.org/wiki/Drainage_basin", html })
  const body = parse(article.html).body
  assert.deepEqual(Array.from(body.querySelectorAll("h2"), node => node.textContent), ["Watershed", "References"])
  assert.equal(body.querySelector("#stub img")?.getAttribute("src"), "https://upload.wikimedia.org/geography.png")
  assert.equal(body.querySelector("a")?.getAttribute("href"), "#cite_note-1")
  assert.equal(wikipediaBody(parse(html), "https://example.org/article"), undefined)
  assert.equal(wikipediaBody(parse("<p>Blocked</p>"), "https://simple.wikipedia.org/wiki/Test"), undefined)
})

test("preserves drawing previews and links to time-based media beside their captions", async () => {
  const thumbnail = "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/69/Printed_books%E2%80%931800.svg/120px-Printed_books.svg.png"
  const html = `<body class="mw-parser-output parsoid-body">
    <figure><a class="mw-file-description" href="./File:Printed_books–1800.svg">
      <img class="mw-file-element" src="${thumbnail}" srcset="${thumbnail} 2x"></a>
      <figcaption>Production of printed books.</figcaption></figure>
    <figure><img class="mw-file-element" src="https://cdn.example.org/thumb/6/69/Graph.svg/120px-Graph.svg.png"></figure>
    <figure><video data-mw-tmh data-durationhint="270" resource="./File:Press.ogv"></video>
      <figcaption>A printing press in use.</figcaption></figure>
    <p><audio data-mw-tmh data-durationhint="8" id="voice"></audio>
      <a href="./File:Voice.ogg" title="Play audio"></a></p></body>`
  const article = await extract({ url: "https://en.wikipedia.org/wiki/History_of_books", html })
  const figures = parse(article.html).querySelectorAll("figure")
  const drawing = figures[0].querySelector("img")
  assert.equal(drawing?.getAttribute("src"), thumbnail)
  assert.equal(drawing?.closest("a")?.href, "https://en.wikipedia.org/wiki/File:Printed_books%E2%80%931800.svg")
  assert.equal(figures[0].querySelector("figcaption")?.textContent, "Production of printed books.")
  assert.equal(figures[1].querySelector("img")?.getAttribute("src"), "https://cdn.example.org/thumb/6/69/Graph.svg/120px-Graph.svg.png")
  assert.equal(figures[2].querySelector("a")?.href, "https://en.wikipedia.org/wiki/File:Press.ogv")
  assert.match(figures[2].textContent!, /4:30[\s\S]*A printing press in use/)
  assert.equal(parse(article.html).querySelector("a#voice")?.textContent, "Listen on Wikipedia (0:08)")
})

test("keeps the rendered map icon inside its offline coordinate link", async () => {
  const article = await extract({url:"https://en.wikipedia.org/wiki/Moon",html:`
    <div id="mw-content-text"><div class="mw-parser-output"><p>A landing.</p>
    <span class="geo-inline"><img class="wmamapbutton noprint" src="/small.png" srcset="/small.png 1x, /large.png 2x">
    <a href="https://geohack.toolforge.org/geohack.php">Coordinates</a></span></div></div>`})
  const icon = parse(article.html).querySelector(".geo-inline a img")
  assert.equal(icon?.getAttribute("alt"),"Map")
  assert.equal(icon?.getAttribute("src"),"https://en.wikipedia.org/large.png")
})
