import assert from "node:assert/strict"
import {mkdtemp, readFile, rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {test} from "node:test"
import JSZip from "jszip"
import {chromium} from "playwright"

const site = "https://anaxonda.github.io"
const helper = site+"/dala/relay.html"
const custom = {url:"https://reader-relay.example.org", turnstileSiteKey:"0x4AAAAAAAAAAAAAAAAAAAAA"}
const publisher = "https://www.smithsonianmag.com"
const article = publisher+"/history/relay-article-180980010/"
const picture = publisher+"/history/relay-article-180980010/illustration.png"
const challenge = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
const extension = process.env.DALA_RELAY_TEST_EXTENSION || fileURLToPath(new URL("./build/extension-chromium/",import.meta.url))
const publisherCheck = '<html><head><title>Just a moment...</title></head><body><h1>Checking your browser</h1></body></html>'
const story = '<html><head><title>Smithsonian public article</title></head><body><article><h1>Smithsonian public article</h1><p>This article explains a small historical discovery and includes enough readable text to demonstrate a complete result from a public archive.</p><figure><img src="illustration.png" alt="Illustration"></figure></article></body></html>'
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z5c8AAAAASUVORK5CYII=","base64")

for (const mode of ["live","archived","custom"]) test("Smithsonian extension fallback · "+mode, async () => {
  const archived = mode === "archived"
  const config = mode === "custom" ? custom : {url:"https://dala-page-relay.edibilia.workers.dev",turnstileSiteKey:"0x4AAAAAAG6ASs5Z4FZo_YJb"}
  const worker = config.url
  const expectedHelper = mode === "custom" ? helper+"#"+new URLSearchParams(config) : helper
  const profile = await mkdtemp(join(tmpdir(),"dala-relay-extension-"))
  const context = await chromium.launchPersistentContext(profile,{
    executablePath:process.env.CHROMIUM || "/usr/bin/chromium",headless:true,
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,"--proxy-server=http://127.0.0.1:9"],
  })
  try {
    context.setDefaultTimeout(25000)
    const seen = []
    let relayCalls = 0
    let openHelper
    const helperTab = new Promise(resolve => {openHelper=resolve})
    const checkHelper = page => {
      page.on("framenavigated", frame => {
        if (frame === page.mainFrame() && frame.url() === expectedHelper) openHelper(page)
      })
      if (page.url() === expectedHelper) openHelper(page)
    }
    context.on("page",checkHelper)
    for (const page of context.pages()) checkHelper(page)
    await context.route("**/*", async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.protocol === "chrome-extension:") return route.continue()
      if (url.origin === publisher) {
        if (url.href === article) {
          seen.push(request.isNavigationRequest() ? "publisher tab" : "direct")
          return route.fulfill({status:403,contentType:"text/html",body:publisherCheck})
        }
        return route.abort()
      }
      if (url.origin === site && url.pathname.startsWith("/dala/")) {
        const name = url.pathname.split("/").at(-1)
        if (url.href === helper) seen.push("helper tab")
        const type = {html:"text/html",js:"text/javascript",css:"text/css"}[name.split(".").at(-1)]
        if (type) return route.fulfill({contentType:type,body:await readFile(new URL("./build/site/"+name,import.meta.url))})
      }
      if (url.href === challenge) {
        seen.push("consent")
        return route.fulfill({contentType:"text/javascript",body:`
          window.turnstile = {
            render(node, options) {
              if (options.sitekey !== ${JSON.stringify(config.turnstileSiteKey)}) throw Error("Wrong site key")
              if (options.action !== "dala_relay") throw Error("Wrong action")
              setTimeout(() => options.callback("mock-proof"), 10)
              return "mock-widget"
            },
            remove() {}
          }
        `})
      }
      if (url.origin === worker) {
        const headers = {
          "Access-Control-Allow-Origin":site,
          "Access-Control-Allow-Methods":"GET",
          "Access-Control-Allow-Headers":"Authorization",
          "Access-Control-Expose-Headers":"X-Relay-Final, X-Relay-Source, X-Relay-Error",
        }
        if (request.method()==="OPTIONS") return route.fulfill({status:204,headers})
        assert.equal(request.headers().origin, site)
        assert.equal(request.headers().cookie, undefined)
        if (url.pathname==="/session") {
          assert.equal(request.headers().authorization,"Bearer mock-proof")
          return route.fulfill({headers,json:{token:"mock-session",expires:Date.now()+60_000}})
        }
        relayCalls++
        assert.equal(request.headers().authorization,"Bearer mock-session")
        if (url.searchParams.get("url")===picture) {
          return route.fulfill({headers:{...headers,"X-Relay-Source":"live"},contentType:"image/png",body:png})
        }
        assert.equal(url.searchParams.get("url"),article)
        return route.fulfill({headers:{...headers,"X-Relay-Source":archived?"wayback;20251207192436":"live"},
          contentType:"text/html",body:story})
      }
      return route.abort()
    })
    const background = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker")
    const id = new URL(background.url()).host
    if (mode === "custom") await background.evaluate(config =>
      chrome.storage.local.set({dalaRelay:{enabled:true,...config}}), config)
    const publisherTab = await context.newPage()
    await publisherTab.goto(article)
    const app = await context.newPage()
    app.on("pageerror",error=>seen.push(error.message))
    await app.goto(`chrome-extension://${id}/app/index.html`)
    await app.waitForFunction(() => typeof document.getElementById("add").onclick === "function")
    await app.locator("#links").fill(article)
    await app.waitForFunction(()=>document.querySelector("#openBlocked").checked)
    const download = app.waitForEvent("download").catch(error => error)
    await app.getByRole("button",{name:"Download EPUB"}).click()
    const consent = await Promise.race([helperTab,download])
    if (consent instanceof Error) throw Error(JSON.stringify({seen,status:await app.locator("#status").textContent(),openBlocked:await app.locator("#openBlocked").isChecked()}),{cause:consent})
    const dialog = consent.getByRole("dialog",{name:"Use the public page relay"})
    await dialog.waitFor({timeout:12000}).catch(async error => {
      throw Error(JSON.stringify({seen,helper:consent.url(),body:await consent.locator("main").textContent(),status:await app.locator("#status").textContent()}),{cause:error})
    })
    assert.equal(relayCalls,0)
    assert.deepEqual(seen,["publisher tab","direct","helper tab"])
    await dialog.getByRole("button",{name:"Use public relay"}).click()
    const book = await download
    if (book instanceof Error) throw Error(JSON.stringify({seen,status:await app.locator("#status").textContent()}),{cause:book})
    const zip = await JSZip.loadAsync(await readFile(await book.path()))
    assert.ok(Object.keys(zip.files).some(name => /^img\d+\./.test(name)))
    await app.getByText(archived?"Wayback snapshot · 2025-12-07 19:24 UTC":"Via public relay",{exact:true}).waitFor()
    assert.equal(relayCalls,2)
    assert.equal(seen.filter(event => event==="helper tab").length,1)
  } finally {
    await context.close()
    await rm(profile,{recursive:true,force:true})
  }
})
