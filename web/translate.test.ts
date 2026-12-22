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

test("Anthropic sends Messages API requests and joins only returned text blocks", async t => {
  isolatedDom(t)
  const request = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, "https://api.anthropic.com/v1/messages")
    assert.equal(init.method, "POST")
    assert.equal(init.redirect, "error")
    assert.equal(init.credentials, "omit")
    const headers = new Headers(init.headers)
    assert.equal(headers.get("Authorization"), "Bearer sk-ant-example")
    assert.equal(headers.get("anthropic-version"), "2026-10-21")
    assert.equal(headers.get("anthropic-dangerous-direct-browser-access"), "true")
    const body = JSON.parse(init.body as string)
    assert.equal(body.model, settings.model)
    assert.equal(body.max_tokens, 8192)
    assert.match(body.system, /JSON array/)
    assert.equal(body.messages[0].role, "user")
    assert.deepEqual(JSON.parse(body.messages[0].content), {
      language: "es", source: "en", items: ["News", "Hello", "reader"],
    })
    return Response.json({ content: [
      { type: "thinking", thinking: "Internal reasoning" },
      { type: "text", text: '["Noticias","Hola",' },
      { type: "tool_use", text: "Unexpected block" },
      { type: "text", text: '"lectora"]' },
    ] })
  })
  const result = await translate(article, {
    ...settings, provider: "Anthropic", key: "sk-ant-example", sourceLanguage: "en", endpoint: "https://example.org",
  })
  assert.equal(result.title, "Noticias")
  assert.match(result.html, /Hola .*lectora/)
  assert.equal(request.mock.callCount(), 1)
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
    if (url.hostname === "api.anthropic.com") return new Response(null, { status: 503 })
    assert.equal(url.hostname, "translate.googleapis.com")
    assert.equal(url.searchParams.get("sl"), "en")
    assert.equal((init.body as URLSearchParams).get("q"), "News\n\nHello")
    assert.equal(new Headers(init.headers).has("Authorization"), false)
    assert.equal(new Headers(init.headers).has("anthropic-dangerous-direct-browser-access"), false)
    return Response.json([[["Noticias\n\nHola"]]])
  })
  const result = await translate({ ...article, html: "<p>Hello Reader</p>" }, {
    ...settings, provider: "Anthropic", key: "sk-ant-example", sourceLanguage: "en",
    fallback: true, glossary: "Reader=Lectura",
  })
  assert.equal(result.html, "<p>Hola Lectura</p>")
  assert.equal(request.mock.callCount(), 2)
})

test("beside the original, whole passages are translated and marked for the reader", async t => {
  isolatedDom(t)
  const seen: string[] = []
  t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    const { items } = JSON.parse(JSON.parse(init.body as string).messages[1].content)
    seen.push(...items)
    return Response.json({ choices: [{ message: { content: JSON.stringify(items.map((item: string) => "es:" + item)) } }] })
  })
  const original = {
    ...article,
    html: '<p>Hello <a href="/somewhere">reader</a>, <b>again</b></p><ul><li>One <i>item</i></li></ul>' +
      '<div>Loose text<p>Inner</p>after <a href="/b">it</a></div><p>Line one<br><br>Line two</p><p><code>x()</code></p>' +
      '<section class="comments"><h2>Comments</h2><ol><li><div class="comment-header">pat 3 hours ago <span class="nav-bar">↑</span></div><div>Reply <i>text</i><ol><li><div>Nested</div></li></ol></div></li></ol></section>',
  }
  const options = { ...settings, language: "Spanish", provider: "Local" }
  for (const display of ["side_by_side", "underneath", "popup_footnote"] as const) {
    seen.length = 0
    const result = await translate(original, { ...options, display })
    assert.deepEqual(seen, ["News", "Hello reader, again", "One item", "Loose text", "Inner", "after it",
      "Line one", "Line two", "Reply text", "Nested"])
    assert.equal(result.title, "News")
    assert.deepEqual(result.titleTranslation, { text: "es:News", language: "es" })
    const doc = new DOMParser().parseFromString(result.html, "text/html")
    const first = doc.querySelector("p")!
    assert.equal(first.textContent, "Hello reader, again")
    assert.equal(first.nextElementSibling?.className, "bitextual-inline-translation bitextual-machine-translation")
    assert.equal(first.nextElementSibling?.textContent, "es:Hello reader, again")
    assert.equal(first.nextElementSibling?.getAttribute("lang"), "es")
    assert.equal(doc.querySelector("li > .bitextual-inline-in")?.textContent, "es:One item")
    assert.equal(doc.querySelector(".comments > h2")?.textContent, "Comments")
    assert.equal(doc.querySelector(".comment-header")?.textContent, "pat 3 hours ago ↑")
    assert.equal(doc.querySelectorAll(".bitextual-inline-translation").length, 9)
  }
  seen.length = 0
  await translate(original, { ...options, display: "underneath", scope: "article" })
  assert.equal(seen.includes("Nested"), false)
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

test("a mismatched API key fails before any request or fallback", async t => {
  isolatedDom(t)
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected request")
  })
  const options = { ...settings, provider: "OpenAI", fallback: true }
  await assert.rejects(translate(article, { ...options, key: "sk-or-example" }), /API key for OpenAI/)
  await assert.rejects(translate(article, { ...options, key: "sk-ant-example" }), /API key for OpenAI/)
  assert.equal(request.mock.callCount(), 0)
})

test("Anthropic queue controls use the extension credential and leave it out of the form field", t => {
  const document = isolatedDom(t, '<div id="mount"></div>')
  const previous = {
    translation_enabled: true, translation_provider: "llm-google", translation_target_lang: "es",
    llm_provider: "openrouter", llm_model: "server-model", llm_api_key: "sk-or-example",
  }
  const anthropic = { enabled: true, key: "sk-ant-example", model: "claude-example" }
  const container = document.getElementById("mount")!
  const read = mountTranslationOptions(container, () => {}, previous, anthropic)
  assert.deepEqual(read(), translationOptionsFromPopup(previous, anthropic))
  assert.equal(read().translation.provider, "Anthropic")
  assert.equal(read().translation.model, "claude-example")
  assert.equal(read().translation.key, "sk-ant-example")
  assert.equal(read().translation.fallback, true)
  assert.equal(container.querySelector<HTMLInputElement>("#key")!.value, "")
  mountTranslationOptions(container, () => {}, previous)
  const services = container.querySelector<HTMLSelectElement>("#llm-provider")!
  assert.equal(Array.from(services.options).some(option => option.value === "Anthropic"), false)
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
