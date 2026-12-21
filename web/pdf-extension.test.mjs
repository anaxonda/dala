import assert from "node:assert/strict"
import {cp,mkdir,mkdtemp,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {test} from "node:test"
import {build} from "esbuild"
import {chromium} from "playwright"

const web = fileURLToPath(new URL(".",import.meta.url))
const publisher = "https://publisher.org"
const pdf = publisher+"/document.pdf?version=1#page=2"
const viewer = publisher+"/viewer"
const embedded = "https://library.org/papers/document"
const direct = "https://library.org/downloads/reading.pdf"

test("extension sends bare PDF URLs for a popup link and a standalone viewer", async () => {
  const scratch = await mkdtemp(join(tmpdir(),"dala-pdf-extension-"))
  const extension = join(scratch,"extension")
  let context
  try {
    await mkdir(join(extension,"app"),{recursive:true})
    await Promise.all([
      cp(new URL("../extension_chrome/chrome-shim.js",import.meta.url),join(extension,"chrome-shim.js")),
      writeFile(join(extension,"worker.js"),"importScripts('chrome-shim.js','background.js');"),
      writeFile(join(extension,"app/index.html"),"<!doctype html><title>Queue</title>"),
      writeFile(join(extension,"manifest.json"),JSON.stringify({
        name:"Dala PDF capture test", version:"1.0", manifest_version:3,
        permissions:["tabs","storage","scripting"], host_permissions:["https://*/*"],
        background:{service_worker:"worker.js"},
        content_scripts:[{matches:["https://*/*"],js:["chrome-shim.js","content.js"],run_at:"document_idle"}],
      })),
      build({entryPoints:[web+"extension/background.js",web+"extension/content.js"],bundle:true,outdir:extension,target:"es2022"}),
    ])
    context = await chromium.launchPersistentContext(join(scratch,"profile"),{
      executablePath:process.env.CHROMIUM || "/usr/bin/chromium",headless:true,
      args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,"--proxy-server=http://127.0.0.1:9"],
    })
    await context.route("**/*", route => {
      const url = new URL(route.request().url())
      if (url.protocol === "chrome-extension:") return route.continue()
      if (url.href===viewer) {
        return route.fulfill({contentType:"text/html",body:`<embed type="application/pdf" src="${embedded}">`})
      }
      return route.abort()
    })
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker",{timeout:10000})
    const tab = await context.newPage()
    await tab.goto(viewer)
    await worker.evaluate(async urls => globalThis.dalaExtension.openSources("add",urls,true),[pdf,viewer,direct])
    const capture = await worker.evaluate(async () => {
      const records = await chrome.storage.local.get(null)
      return Object.entries(records).find(([key])=>key.startsWith("dalaCapture:"))?.[1]
    })
    assert.deepEqual(capture, [pdf,embedded,direct].map(url=>({url,via:"extension",pdfUrl:true})))
  } finally {
    await context?.close()
    await rm(scratch,{recursive:true,force:true})
  }
})
