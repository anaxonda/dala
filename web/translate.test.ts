import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { translate } from "./translate.ts"

const article = {
  url: "https://example.org/story",
  title: "News",
  author: "Pat",
  html: '<p>Hello <a href="https://example.org/link">reader</a>!</p><pre>print()</pre>',
}
const settings = { language: "es", model: "example-model", key: "", endpoint: "" }

test("Google translates title and visible text while preserving markup", async t => {
  const { window } = new JSDOM("")
  t.after(() => window.close())
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.origin, "https://translate.googleapis.com")
    assert.equal(url.searchParams.get("client"), "gtx")
    assert.equal(url.searchParams.get("tl"), "es")
    assert.equal((init.body as URLSearchParams).get("q"), "News\n\nHello\n\nreader")
    assert.equal(init.headers, undefined)
    assert.equal(init.referrerPolicy, "no-referrer")
    return Response.json([[["Noticias\n\nHola\n\nlectora"]]])
  })
  const original = globalThis.DOMParser
  globalThis.DOMParser = window.DOMParser
  t.after(() => { globalThis.DOMParser = original })
  const translated = await translate(article, { ...settings, provider: "google" })
  assert.deepEqual(translated, {
    ...article,
    title: "Noticias",
    html: '<p>Hola <a href="https://example.org/link">lectora</a>!</p><pre>print()</pre>',
  })
})

test("Google reports an upstream rate limit without retrying", async t => {
  const { window } = new JSDOM("")
  t.after(() => window.close())
  const original = globalThis.DOMParser
  globalThis.DOMParser = window.DOMParser
  t.after(() => { globalThis.DOMParser = original })
  const request = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 429 }))

  await assert.rejects(translate(article, { ...settings, provider: "google" }), /Google Translate.*HTTP 429/)
  assert.equal(request.mock.callCount(), 1)
})

test("OpenAI-compatible services receive text and their own credentials", async t => {
  const { window } = new JSDOM("")
  t.after(() => window.close())
  const original = globalThis.DOMParser
  globalThis.DOMParser = window.DOMParser
  t.after(() => { globalThis.DOMParser = original })
  const cases = [
    ["OpenAI", "https://api.openai.com/v1/chat/completions", "example-openai"],
    ["OpenRouter", "https://openrouter.ai/api/v1/chat/completions", "example-router"],
    ["Local", "http://localhost:11434/v1/chat/completions", ""],
  ]
  let call = 0
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    const [, address, key] = cases[call++]
    assert.equal(url.href, address)
    assert.equal(new Headers(init.headers).get("Authorization"), key ? `Bearer ${key}` : null)
    const body = JSON.parse(init.body as string)
    assert.equal(body.model, settings.model)
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      language: "es", items: ["News", "Hello", "reader"],
    })
    return Response.json({
      choices: [{ message: { content: '["Noticias","<em>Hola</em>","lectora"]' } }],
    })
  })
  for (const [provider, , key] of cases) {
    const result = await translate(article, { ...settings, provider, key, endpoint: "http://localhost:11434/v1/" })
    assert.match(result.html, /&lt;em&gt;Hola&lt;\/em&gt;/)
  }
  assert.equal(call, cases.length)
})
