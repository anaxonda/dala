import assert from "node:assert/strict"
import {test} from "node:test"
import {JSDOM} from "jsdom"
import {isPdfUrl, pdfDocumentUrl} from "./pdf-source.ts"
import {extensionNetwork} from "./extension-network.ts"

const source = "https://publisher.org/papers/reading.pdf"

test("recognizes direct PDF links without accepting a viewer query or credentials", () => {
  assert.equal(isPdfUrl(source+"?edition=2#page=3"),true)
  assert.equal(isPdfUrl("https://publisher.org/papers/reading%2EPDF"),true)
  assert.equal(isPdfUrl("https://publisher.org/viewer?file=reading.pdf"),false)
  assert.equal(isPdfUrl("https://user:key@publisher.org/reading.pdf"),false)
  assert.equal(isPdfUrl("file:///home/reading.pdf"),false)
})

test("recognizes a standalone embedded PDF and leaves articles with attachments intact", () => {
  const url = "https://publisher.org/papers/viewer"
  const doc = (html: string) => new JSDOM(html,{url}).window.document
  assert.equal(pdfDocumentUrl(doc('<main><embed src="reading.pdf#page=2" type="application/pdf"></main>'),url),source+"#page=2")
  assert.equal(pdfDocumentUrl(doc('<object type="application/pdf" data="https://library.org/document"></object>'),url),"https://library.org/document")
  assert.equal(pdfDocumentUrl(doc('<article><p>Read about the discovery.</p><iframe src="reading.pdf"></iframe></article>'),url),undefined)
  assert.equal(pdfDocumentUrl(doc('<iframe src="https://wrong:secret@publisher.org/bad.pdf"></iframe>'),url),undefined)
  assert.equal(pdfDocumentUrl(doc('<embed type="application/pdf" src="about:blank">'),url),url)
  const native = doc("<body></body>")
  Object.defineProperty(native,"contentType",{value:"application/pdf"})
  assert.equal(pdfDocumentUrl(native,url),url)
  assert.equal(pdfDocumentUrl(doc(""),"file:///home/reading.pdf"),undefined)
})

test("extension accepts PDF MIME directly and bounds PDFs returned by the relay bridge", async t => {
  const pdf = "%PDF-1.4\nexample test payload\n%%EOF\n"
  const directCalls: RequestInit[] = []
  let reply: {contentType:string, finalUrl:string, pdf:string, source:string} | undefined
  let opened = 0
  let ports = 0
  t.mock.method(globalThis,"fetch",async (_url: URL, init?: RequestInit) => {
    directCalls.push(init ?? {})
    return reply ? new Response(null,{status:403}) :
      new Response(pdf,{headers:{"Content-Type":"application/pdf"}})
  })
  const global = globalThis as typeof globalThis & {chrome?:unknown}
  const prior = global.chrome
  global.chrome = {runtime:{connect:() => {
    ports++
    let receive: (message: object) => void
    return {
      onMessage:{addListener(handler: typeof receive) {receive=handler}},
      onDisconnect:{addListener() {}},
      disconnect() {},
      postMessage(message: {id: string, existing:boolean, allowOpen:boolean}) {
        if (message.allowOpen) opened++
        queueMicrotask(() => receive({id:message.id,reply:message.existing ? undefined : reply}))
      },
    }
  }}}
  const controller = new AbortController()
  const options = {primary:true,image:false,includeCookies:true,openBlocked:true,signal:controller.signal}
  try {
    const direct = await extensionNetwork(source, options)
    assert.equal(direct.headers.get("content-type"),"application/pdf")
    assert.equal(await direct.text(),pdf)
    assert.equal(directCalls[0].credentials,"include")
    assert.equal(opened,0)

    reply = {
      contentType:"application/pdf", finalUrl:source,
      pdf:"data:application/pdf;base64,"+Buffer.from(pdf).toString("base64"), source:"live",
    }
    const relayed = await extensionNetwork(source,options)
    assert.equal(relayed.headers.get("content-type"),"application/pdf")
    assert.equal(await relayed.text(),pdf)
    assert.equal(ports,1)
    assert.equal(opened,1)

    reply.pdf = "data:application/pdf;base64,"+Buffer.alloc(10_000_001).toString("base64")
    await assert.rejects(extensionNetwork(source,options),/could not read a public copy/)
  } finally {
    controller.abort()
    global.chrome = prior
  }
})
