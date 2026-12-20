import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import { JSDOM } from "jsdom"
import { clearTranslationCache, summarize, translate } from "./translate.ts"
import { mountTranslationOptions, translationOptionsFromPopup } from "./translation-options.ts"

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
    language: "es",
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

function isolatedDom(t: TestContext, html = "") {
  const { window } = new JSDOM(html, { url: "https://dala.example.org" })
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  const parser = globalThis.DOMParser
  globalThis.DOMParser = window.DOMParser
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: window.localStorage })
  t.after(() => {
    globalThis.DOMParser = parser
    if (original) Object.defineProperty(globalThis, "localStorage", original)
    else Reflect.deleteProperty(globalThis, "localStorage")
    window.close()
  })
  return window.document
}

test("explicit fallback uses the selected source language and enforces the glossary", async t => {
  isolatedDom(t)
  const request = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    if (url.hostname === "openrouter.ai") return new Response(null, { status: 503 })
    assert.equal(url.hostname, "translate.googleapis.com")
    assert.equal(url.searchParams.get("sl"), "en")
    assert.equal((init.body as URLSearchParams).get("q"), "News\n\nHello")
    assert.equal(new Headers(init.headers).has("Authorization"), false)
    return Response.json([[["Noticias\n\nHola"]]])
  })
  const result = await translate({ ...article, html: "<p>Hello Reader</p>" }, {
    ...settings, provider: "OpenRouter", key: "example", sourceLanguage: "en",
    fallback: true, glossary: "Reader=Lectura",
  })
  assert.equal(result.html, "<p>Hola Lectura</p>")
  assert.equal(request.mock.callCount(), 2)
})

test("bilingual modes preserve comments, paragraph links and in-book note targets", async t => {
  isolatedDom(t)
  const original = {
    ...article,
    html: '<p>Hello <a href="/somewhere">reader</a></p><figure><figcaption>Caption</figcaption></figure>' +
      '<section class="comments"><h2>Comments</h2><p>Discussion</p></section>',
  }
  t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    const payload = JSON.parse(JSON.parse(init.body as string).messages[1].content)
    assert.deepEqual(payload.items, ["News", "Hello", "reader"])
    return Response.json({ choices: [{ message: { content: '["Noticias","Hola","lectora"]' } }] })
  })
  const options = { ...settings, provider: "Local", scope: "article" as const }
  for (const display of ["side_by_side", "underneath", "popup_footnote"] as const) {
    const result = await translate(original, { ...options, display })
    const document = new DOMParser().parseFromString(result.html, "text/html")
    assert.equal(result.title, "News")
    assert.equal(document.querySelector(".comments > h2")?.textContent, "Comments")
    assert.equal(document.querySelector("figcaption")?.textContent, "Caption")
    assert.equal(document.querySelector("a[href='/somewhere']")?.textContent, "reader")
    if (display === "side_by_side") {
      assert.equal(document.querySelector("table td:nth-child(2) a")?.textContent, "lectora")
    } else if (display === "underneath") {
      assert.equal(document.querySelector(".dala-translation a")?.textContent, "lectora")
    } else {
      const ref = document.querySelector('a[role="doc-noteref"]')!
      const note = document.querySelector(ref.getAttribute("href")!)!
      assert.equal(note.getAttribute("epub:type"), "footnote")
      assert.match(note.textContent!, /Hola lectora/)
      assert.equal(note.querySelector("a")?.getAttribute("href"), "#" + ref.id)
    }
  }
})

test("the optional cache is reused and can be cleared", async t => {
  isolatedDom(t)
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: '["Noticias","Hola","lectora"]' } }] }))
  const options = { ...settings, provider: "OpenRouter", key: "secret", cache: true }
  await translate(article, options)
  await translate(article, options)
  assert.equal(request.mock.callCount(), 1)
  assert.doesNotMatch(localStorage.getItem("dala:translation-cache")!, /secret/)
  clearTranslationCache()
  await translate(article, options)
  assert.equal(request.mock.callCount(), 2)
})

test("summary uses the configured AI, inserts plain text and omits the discussion", async t => {
  isolatedDom(t)
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.hostname, "generativelanguage.googleapis.com")
    assert.equal(new Headers(init.headers).get("x-goog-api-key"), "example-key")
    const payload = JSON.parse(init.body as string)
    assert.doesNotMatch(payload.contents[0].parts[0].text, /Private discussion/)
    return Response.json({ candidates: [{ content: { parts: [{ text: "A <b>brief</b> summary." }] } }] })
  })
  const result = await summarize({
    ...article, html: article.html + '<section class="comments">Private discussion</section>',
  }, { ...settings, provider: "", llmProvider: "Gemini", key: "example-key" })
  assert.match(result.html, /^<aside class="dala-summary"><h2>AI summary<\/h2><p>A &lt;b&gt;brief&lt;\/b&gt; summary\.<\/p>/)
})

test("translation controls inherit legacy options without redistributing a mismatched key", t => {
  const document = isolatedDom(t, '<div id="mount"></div>')
  const previous = {
    translation_enabled: true,
    translation_provider: "llm-google",
    translation_target_lang: "Spanish",
    translation_display: "side_by_side",
    summary: true,
    llm_provider: "openai",
    llm_api_key: "sk-or-test",
  }
  const read = mountTranslationOptions(document.getElementById("mount")!, () => {}, previous)
  assert.deepEqual(read(), translationOptionsFromPopup(previous))
  assert.equal(read().translation.key, "")
  assert.equal(read().translation.language, "es")
  assert.equal(read().translation.fallback, true)
  assert.equal(read().summary, true)
})

test("a mismatched or unsupported API key fails before any request or fallback", async t => {
  isolatedDom(t)
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected request")
  })
  const options = { ...settings, provider: "OpenAI", fallback: true }
  await assert.rejects(translate(article, { ...options, key: "sk-or-example" }), /API key for OpenAI/)
  await assert.rejects(translate(article, { ...options, key: "sk-ant-example" }), /Choose a supported AI provider/)
  assert.equal(request.mock.callCount(), 0)
})

test("switching the AI service clears an inherited API key", t => {
  const document = isolatedDom(t, '<div id="mount"></div>')
  const read = mountTranslationOptions(document.getElementById("mount")!, () => {}, {
    summary: true, llm_provider: "openrouter", llm_api_key: "sk-or-example",
  })
  assert.equal(read().translation.key, "sk-or-example")
  const provider = document.querySelector<HTMLSelectElement>("#llm-provider")!
  provider.value = "Gemini"
  provider.dispatchEvent(new document.defaultView!.Event("change"))
  assert.equal(read().translation.llmProvider, "Gemini")
  assert.equal(read().translation.key, "")
})
