import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {test} from "node:test"
import JSZip from "jszip"
import {chromium} from "playwright"

const site = "https://anaxonda.github.io"
const shell = site + "/dala/"
const relay = "https://test-relay.workers.dev"
const direct = "https://publisher.org/direct"
const blocked = "https://publisher.org/blocked"
const final = "https://writer.org/2025/story"
const image = "https://writer.org/2025/photo.png"
const html = '<html><head><title>Local relay article</title></head><body><article><h1>Local relay article</h1><p>A substantial paragraph for the public reading queue. It contains enough original text to demonstrate a complete readable document and avoid the short document fallback.</p></article></body></html>'
const withImage = html.replace("</article>", '<figure><img src="photo.png" alt="A small image"></figure></article>')
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z5c8AAAAASUVORK5CYII=", "base64")
const challenge = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

test("public queue tries direct first and relays only after consent", async () => {
  const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM || "/usr/bin/chromium"})
  try {
    const context = await browser.newContext()
    context.setDefaultTimeout(9000)
    const app = await context.newPage()
    let sessions = 0, challenges = 0, cap = false, rejectOnce = true
    const targets = []
    await context.route("**/*", async route => {
      const request = route.request()
      const url = new URL(request.url())
      const headers = {
        "Access-Control-Allow-Origin": site,
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Authorization",
        "Access-Control-Expose-Headers": "X-Relay-Error, X-Relay-Final, X-Relay-Source",
      }
      if (url.href.startsWith(shell)) {
        const name = url.pathname.slice("/dala/".length) || "index.html"
        if (name === "relay-config.js") {
          return route.fulfill({contentType:"text/javascript", body:`export const relayConfig = {url:${JSON.stringify(relay)},turnstileSiteKey:"test-site-key"}`})
        }
        const type = {html:"text/html", js:"text/javascript", css:"text/css"}[name.split(".").at(-1)]
        return route.fulfill({contentType:type, body:await readFile(new URL("build/site/"+name, import.meta.url))})
      }
      if (url.href === direct) return route.fulfill({contentType:"text/html", headers, body:html})
      if (url.href === challenge) {
        challenges++
        return route.fulfill({contentType:"text/javascript", body:`
          window.turnstile = {
            render(node, options) {
              if (options.action !== "dala_relay") throw Error("Wrong action")
              if (options.appearance === "interaction-only") {
                const dialog = node.closest("dialog")
                window.initialState = [dialog.open, dialog.querySelectorAll("button,p").length]
                if (window.interact) {
                  node.textContent = "Check this browser"
                  options["before-interactive-callback"]()
                  window.complete = () => {
                    options["after-interactive-callback"]()
                    window.closedAfter = !dialog.open
                    options.callback("mock-proof")
                  }
                  return "mock-widget"
                }
              }
              setTimeout(() => options.callback("mock-proof"), 10)
              return "mock-widget"
            },
            remove() {}
          }
        `})
      }
      if (url.origin !== relay) return route.abort()
      if (request.method() === "OPTIONS") return route.fulfill({status:204, headers})
      assert.equal(request.headers().cookie, undefined)
      if (url.pathname === "/session") {
        assert.equal(request.headers().authorization, "Bearer mock-proof")
        assert.equal(url.search, "")
        return route.fulfill({headers, json:{token:"mock-session-"+(++sessions),expires:Date.now()+60_000}})
      }
      assert.equal(request.headers().authorization, "Bearer mock-session-"+(cap ? 2 : sessions))
      const target = url.searchParams.get("url")
      targets.push(target)
      if (rejectOnce) {
        rejectOnce = false
        return route.fulfill({status:401,headers:{...headers,"X-Relay-Error":"session"}})
      }
      if (cap) return route.fulfill({status:429,headers:{...headers,"X-Relay-Error":"daily"}})
      if (target === image) return route.fulfill({contentType:"image/png", headers, body:png})
      assert.equal(target, blocked)
      return route.fulfill({
        contentType:"text/html", body:withImage,
        headers:{...headers,"X-Relay-Final":final,"X-Relay-Source":"wayback;20251207192436"},
      })
    })
    await app.goto(shell)
    const field = app.locator("#links")
    await field.fill(direct)
    await app.getByRole("button",{name:"Add links"}).click()
    await app.getByText("Pages added.",{exact:true}).waitFor()
    assert.equal(challenges, 0)
    assert.deepEqual(targets, [])
    await app.getByRole("button",{name:"Clear queue"}).click()
    await field.fill(blocked)
    await app.getByRole("button",{name:"Add links"}).click()
    const prompt = app.getByRole("dialog",{name:"Use the public page relay"})
    await prompt.waitFor()
    assert.match(await prompt.textContent(), /including query strings/)
    assert.equal(challenges, 0)
    await prompt.getByRole("button",{name:"Skip relay"}).click()
    await app.locator("#relay-error").getByText(/Public relay skipped/).waitFor()
    await app.getByText("Some links need to be opened first.",{exact:true}).waitFor()
    await app.getByRole("button",{name:"Clear queue"}).click()
    await field.fill(blocked)
    const download = app.waitForEvent("download")
    await app.getByRole("button",{name:"Download EPUB"}).click()
    await prompt.getByRole("button",{name:"Use public relay"}).click()
    await prompt.getByRole("button",{name:"Use public relay"}).click()
    const book = await download
    const zip = await JSZip.loadAsync(await readFile(await book.path()))
    assert.ok(Object.keys(zip.files).some(name => /^img\d+\./.test(name)), Object.keys(zip.files).join(", "))
    assert.match(await app.locator("#relay-source").textContent(), /2025-12-07 19:24 UTC/)
    assert.equal(challenges, 1)
    assert.equal(sessions, 2)
    assert.deepEqual(targets, [blocked, blocked, image])
    const api = app.evaluate(async ({relay, blocked}) => {
      const dala = await import("./lib/dala.js")
      const fetcher = dala.relay({url: relay, turnstileSiteKey: "test-site-key"})
      const page = await dala.capture(blocked, {fetcher})
      const book = await dala.makeEpub([page], {fetcher})
      return [page.finalUrl, book.epub.length, book.omitted.length]
    }, {relay, blocked})
    await prompt.getByRole("button",{name:"Use public relay"}).click()
    const [destination, length, omitted] = await api
    assert.equal(destination, final)
    assert.ok(length > 0)
    assert.equal(omitted, 0)
    assert.equal(sessions, 3)
    assert.deepEqual(targets.slice(-2), [blocked, image])
    cap = true
    await app.getByText(/^EPUB ready/).waitFor()
    await field.fill("https://publisher.org/cap")
    await app.getByRole("button",{name:"Add links"}).click()
    await app.getByText(/daily limit/).waitFor()
    cap = false
    const run = (interact, addHint) => app.evaluate(async ({relay,blocked,interact,addHint}) => {
      window.interact = interact
      const dala = await import("./lib/dala.js")
      let reported
      const fetcher = dala.relay({
        url:relay, turnstileSiteKey:"test-site-key", consented:true,
        appName:"epub-tools", addHint, onError:e=>{reported=e.message}
      })
      try {
        const page = await dala.capture(blocked,{fetcher})
        return [page.finalUrl,window.initialState,window.closedAfter]
      } catch(e) { return [e.code,e.message,reported] }
    },{relay,blocked,interact,addHint})
    assert.deepEqual(await run(false), [final, [false,0], undefined])
    const interactive = run(true)
    const check = app.getByRole("dialog",{name:"Browser verification"})
    await check.waitFor()
    assert.equal(await check.textContent(), "Check this browser")
    assert.equal(await check.locator("button,p").count(), 0)
    await app.evaluate(()=>window.complete())
    assert.deepEqual(await interactive, [final,[false,0],true])
    await check.waitFor({state:"detached"})
    const hint = "Open the page and tap the bookmarklet."
    const dismissed = run(true,hint)
    await check.waitFor()
    await app.keyboard.press("Escape")
    const [code,message,reported] = await dismissed
    assert.equal(code,"relay-declined")
    assert.equal(message,reported)
    assert.equal(message,"Public relay skipped. "+hint)
    const branded = run(true)
    await check.waitFor()
    await app.keyboard.press("Escape")
    assert.match((await branded)[1],/use Add to epub-tools\./)
    assert.equal(sessions,5)
  } finally {
    await browser.close()
  }
})
