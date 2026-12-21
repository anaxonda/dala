import assert from "node:assert/strict"
import {fileURLToPath} from "node:url"
import {test} from "node:test"
import {build} from "esbuild"
import {chromium} from "playwright"

const root = fileURLToPath(new URL(".",import.meta.url))
const shell = "https://dala.test"
const pdf = "https://documents.example/papers/report.pdf"
const [loader,script,bridge] = await Promise.all([
  build({entryPoints:[root+"bookmarklet.ts"],bundle:true,format:"esm",write:false}),
  build({entryPoints:[root+"capture.ts"],bundle:true,format:"iife",write:false}),
  build({stdin:{contents:`
    import {receiveCapture} from "./bookmarklet.ts"
    receiveCapture(new URLSearchParams(location.search).get("receive"), page => {window.captured=page},
      text => {document.body.textContent=text})
  `, resolveDir:root},bundle:true,format:"iife",write:false}),
])
const {bookmarklet} = await import("data:text/javascript;base64,"+Buffer.from(loader.outputFiles[0].text).toString("base64"))
const code = decodeURIComponent(bookmarklet(shell+"/index.html").slice("javascript:".length))

test("a stand-alone PDF embed sends only the PDF URL with hosted and inline bookmarks", async () => {
  const browser = await chromium.launch({
    executablePath:process.env.CHROMIUM || "/usr/bin/chromium",headless:true,
    args:["--proxy-server=http://127.0.0.1:9"],
  })
  try {
    for (const csp of [undefined,"script-src 'none'"]) {
      const context = await browser.newContext()
      await context.route("**/*", route => {
        const url = new URL(route.request().url())
        if (url.origin === shell) {
          if (url.pathname === "/index.html") return route.fulfill({contentType:"text/html",body:'<body><script src="/receive.js"></script></body>'})
          if (url.pathname === "/receive.js") return route.fulfill({contentType:"text/javascript",body:bridge.outputFiles[0].text})
          if (url.pathname === "/capture.js") return route.fulfill({contentType:"text/javascript",body:script.outputFiles[0].text})
        }
        if (url.href === "https://publisher.org/viewer") {
          return route.fulfill({contentType:"text/html",headers:csp?{"Content-Security-Policy":csp}:{},
            body:`<object data="${pdf}" type="application/pdf"></object>`})
        }
        return route.abort()
      })
      const page = await context.newPage()
      await page.goto("https://publisher.org/viewer")
      const [receiver] = await Promise.all([context.waitForEvent("page"),page.evaluate(code)])
      await receiver.waitForFunction(() => window.captured,undefined,{timeout:10000})
      assert.deepEqual(await receiver.evaluate(() => window.captured),{url:pdf,via:"bookmarklet",pdfUrl:true})
      await context.close()
    }
  } finally {
    await browser.close()
  }
})
