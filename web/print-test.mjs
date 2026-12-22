import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "esbuild"
import JSZip from "jszip"
import { chromium, firefox } from "playwright"

const useFirefox = process.argv.includes("firefox")
const local = await mkdtemp(join(tmpdir(), "dala-print-"))
const title = "Readings & Notes"
const chapterTitles = ["Chapter One", "Chapter Two"]
const zip = new JSZip()
zip.file("book.opf", `<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Readings &amp; Notes</dc:title></metadata>
  <manifest><item id="one" href="one.xhtml"/><item id="two" href="two.xhtml"/></manifest>
  <spine><itemref idref="one"/><itemref idref="two"/></spine></package>`)
const paragraphs = Array.from({ length: 58 }, (_, index) =>
  `<p>Passage ${index + 1}. The river curves around the rocks. We follow the shoreline and listen to the waves. The lighthouse marks the far end of the bay.</p>`).join("")
zip.file("one.xhtml", `<html><body><h1>Chapter One</h1>${paragraphs}</body></html>`)
zip.file("two.xhtml", `<html><body><h1>Chapter Two</h1><p>Another shore.</p></body></html>`)
const bytes = Array.from(await zip.generateAsync({ type: "uint8array" }))
zip.file("book.opf", '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Only one</dc:title></metadata><manifest><item id="one" href="only.xhtml"/></manifest><spine><itemref idref="one"/></spine></package>')
zip.file("only.xhtml", "<html><body><h1>Only one</h1><p>A shore.</p></body></html>")
const singleBytes = Array.from(await zip.generateAsync({ type: "uint8array" }))
const module = (await build({
  stdin: { contents: 'export { printBook, renderPrintHtml } from "./output.ts"', resolveDir: new URL(".", import.meta.url).pathname, loader: "ts" },
  bundle: true, format: "esm", write: false,
})).outputFiles[0].text
const pagination = await readFile(new URL("./build/site/print-pagination.js", import.meta.url))
let requests = 0
const server = createServer((request, response) => {
  if (request.url === "/output.js") response.writeHead(200, { "content-type": "text/javascript" }).end(module)
  else if (request.url === "/print-pagination.js") {
    requests++
    response.writeHead(200, { "content-type": "text/javascript" }).end(pagination)
  } else {
    response.writeHead(200, { "content-type": "text/html",
      "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; frame-src 'self' blob:" })
      .end("<!doctype html><title>Print testing</title>")
  }
})
let browser
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  browser = await (useFirefox ? firefox.launch({ headless: true }) :
    chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", headless: true }))
  const tab = await browser.newPage()
  await tab.goto("http://127.0.0.1:" + server.address().port)
  const print = await tab.evaluate(async ({ bytes, useFirefox }) => {
    const { printBook, renderPrintHtml } = await import("/output.js")
    const book = new Uint8Array(bytes).buffer
    const printCalls = []
    // Replace the print dialog with an observation of the frame at the moment
    // it would print. Actual native Chromium PDF is checked separately below.
    const create = document.createElement.bind(document)
    document.createElement = tag => {
      const element = create(tag)
      if (tag === "iframe") element.addEventListener("load", () => {
        element.contentWindow.print = () => printCalls.push(element)
      })
      return element
    }
    await printBook(book, "ereader")
    const [frame] = printCalls
    const doc = frame?.contentDocument
    const pages = Array.from(doc?.querySelectorAll(".pagedjs_page") ?? [], page => {
      const top = page.querySelector(".pagedjs_margin-top-center .pagedjs_margin-content")
      const bottom = page.querySelector(".pagedjs_margin-bottom-right .pagedjs_margin-content")
      return {
        header: frame.contentWindow.getComputedStyle(top, "::after").content,
        page: frame.contentWindow.getComputedStyle(bottom, "::after").content,
        number: Number(page.dataset.pageNumber),
        text: page.querySelector(".pagedjs_page_content").textContent,
      }
    })
    const toc = Array.from(doc?.querySelectorAll(".print-contents a") ?? [], link => ({
      text: link.textContent,
      target: doc.getElementById(link.hash.slice(1))?.querySelector("h1")?.textContent,
      page: doc.getElementById(link.hash.slice(1))?.closest(".pagedjs_page")?.dataset.pageNumber,
    }))
    const titleDuring = document.title
    const frameTitle = doc?.title
    const pageCount = doc?.querySelector(".pagedjs_pages")?.style.getPropertyValue("--pagedjs-page-count")
    frame?.contentWindow.dispatchEvent(new Event("afterprint"))
    return { called: printCalls.length, frameRemoved: !frame?.isConnected, pages,
      titleAfter: document.title, titleDuring, frameTitle, pageCount, toc,
      html: useFirefox ? [] : await Promise.all(["letter", "a4", "ereader"].map(size => renderPrintHtml(book, size))) }
  }, { bytes, useFirefox })
  assert.equal(print.called, 1)
  assert.ok(print.frameRemoved)
  assert.equal(print.titleDuring, title)
  assert.equal(print.frameTitle, title)
  assert.equal(print.titleAfter, "Print testing")
  assert.deepEqual(print.toc.map(({text, target}) => [text, target]), chapterTitles.map(text => [text, text]))
  // one article: its title starts the first page, with no contents page and no blank one
  const single = await tab.evaluate(async ({ bytes }) => {
    const { printBook } = await import("/output.js")
    let frame
    const create = document.createElement
    document.createElement = tag => {
      const element = create(tag)
      if (tag === "iframe") element.addEventListener("load", () => { element.contentWindow.print = () => { frame = element } })
      return element
    }
    await printBook(new Uint8Array(bytes).buffer, "letter")
    const doc = frame.contentDocument
    const pages = Array.from(doc.querySelectorAll(".pagedjs_page_content"), page => page.textContent.trim())
    return { pages, text: doc.body.textContent.trim(), contents: Boolean(doc.querySelector(".print-contents")) }
  }, { bytes: singleBytes })
  assert.equal(single.contents, false)
  if (useFirefox) {
    assert.equal(single.pages.length, 1)
    assert.match(single.pages[0], /^Only one/)
  } else assert.match(single.text, /^Only one/)
  if (useFirefox) {
    assert.equal(requests, 1)
    assert.ok(print.pages.length >= 4)
    for (const [index, page] of print.pages.entries()) {
      const chapter = index === 0 ? "" : index === print.pages.length - 1 ? chapterTitles[1] : chapterTitles[0]
      assert.equal(page.header, `"${chapter ? title + " · " + chapter : title}"`)
      assert.equal(page.page, 'counter(page) " / " counter(pages)')
      assert.equal(page.number, index + 1)
      assert.ok(page.text.trim())
    }
    assert.deepEqual(print.toc.map(entry => Number(entry.page)), [2, print.pages.length])
    assert.equal(Number(print.pageCount), print.pages.length)
    assert.match(print.pages[0].text, /Contents/)
    assert.match(print.pages[1].text, /^Chapter One/)
    assert.match(print.pages.at(-1).text, /^Chapter Two/)
    assert.equal(Array.from(print.pages.map(page => page.text).join("").matchAll(/Passage /g)).length, 58)
  } else {
    assert.equal(requests, 0)
    assert.equal(print.pages.length, 0)
    // Render the generated native document as the top-level print target.
    for (const [index, dimensions] of [[612, 792], [595, 842], [255, 340]].entries()) {
      const pdf = join(local, `book-${index}.pdf`)
      await tab.setContent(print.html[index])
      await tab.pdf({ path: pdf, preferCSSPageSize: true })
      const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" })
      assert.match(info, /Title:\s+Readings & Notes/)
      const [, width, height] = info.match(/Page size:\s+([\d.]+) x ([\d.]+) pts/)
      assert.ok(Math.abs(Number(width) - dimensions[0]) < 1.5, info)
      assert.ok(Math.abs(Number(height) - dimensions[1]) < 1.5, info)
      const pages = execFileSync("pdftotext", [pdf, "-"], { encoding: "utf8" }).trimEnd().split("\f").map(page => page.trim())
      assert.ok(pages.length >= 4)
      for (const [index, page] of pages.entries()) {
        const chapter = index === 0 ? "" : index === pages.length - 1 ? chapterTitles[1] : chapterTitles[0]
        assert.ok(page.startsWith((chapter ? title + " · " + chapter : title) + "\n"), page)
        assert.match(page, new RegExp(`\\n${index + 1}\\s*/\\s*${pages.length}$`))
      }
      assert.match(pages[0], /\nContents\n/)
      assert.match(pages[1], /\nChapter One\n/)
      assert.match(pages.at(-1), /\nChapter Two\n/)
      assert.equal(Array.from(pages.join("").matchAll(/Passage /g)).length, 58)
      const destinations = execFileSync("pdfinfo", ["-dests", pdf], { encoding: "utf8" })
      assert.match(destinations, /\b2\s+\[.*\]\s+"chapter-1"/)
      assert.match(destinations, new RegExp(`\\b${pages.length}\\s+\\[.*\\]\\s+"chapter-2"`))
    }
  }
  console.log(useFirefox ? "Firefox paginated print frame" : "Chromium native PDF")
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
  await rm(local, { recursive: true, force: true })
}
