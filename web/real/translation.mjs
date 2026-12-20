import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { parseEnv } from "node:util"
import { JSDOM } from "jsdom"
import { extract } from "../extract.ts"
import { translate } from "../translate.ts"

const sources = {
  google: {
    url: "https://simple.wikipedia.org/wiki/Karst",
    sourceWord: /limestone/i,
    translatedWord: /caliza/i,
  },
  openrouter: {
    url: "https://simple.wikipedia.org/wiki/Drainage_basin",
    sourceWord: /drainage basin/i,
    translatedWord: /cuenca/i,
  },
}
const model = "openai/gpt-6-luna"
const catalogUrl = "https://openrouter.ai/api/v1/models"
const [provider, envFile] = process.argv.slice(2)
const source = sources[provider]
if (!source || (provider === "openrouter" && !envFile)) {
  process.stderr.write("Usage: node web/real/translation.mjs google | openrouter <env-file>\n")
  process.exit(1)
}

const { window } = new JSDOM("")
Object.assign(globalThis, { window, DOMParser: window.DOMParser })
const nativeFetch = globalThis.fetch
const parse = html => new DOMParser().parseFromString(html, "text/html")

async function run() {
  async function get(url) {
    const response = await nativeFetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`Public GET returned HTTP ${response.status}`)
    return response
  }

  const article = await extract({ url: source.url, html: await (await get(source.url)).text() })
  const original = parse(article.html)
  const originalText = original.body.textContent
  assert.match(originalText, source.sourceWord)
  const maxCharacters = provider === "openrouter" ? 3500 : 7000
  assert.ok(originalText.length < maxCharacters, `Expected one small public article, found ${originalText.length} characters`)

  let key = ""
  if (provider === "openrouter") {
    const { data } = await (await get(catalogUrl)).json()
    const listing = data.find(entry => entry.id === model)
    assert.ok(listing, "The requested model is absent from the public catalog")
    const prompt = Number(listing.pricing.prompt) * 1e6
    const completion = Number(listing.pricing.completion) * 1e6
    assert.ok(prompt >= 0 && prompt <= 1 && completion >= 0 && completion <= 2,
      "Published token prices exceed the smoke-test price limit")
    console.log(JSON.stringify({ model, promptUsdPerMillion: prompt, completionUsdPerMillion: completion }))
    key = parseEnv(await readFile(envFile, "utf8")).OPENROUTER_API_KEY
    assert.ok(key, "The supplied env file does not contain an OpenRouter key")
  }

  let requests = 0
  let cost = 0
  globalThis.fetch = async (url, init) => {
    requests += 1
    const headers = new Headers(init.headers)
    headers.set("User-Agent", "Mozilla/5.0")
    assert.ok(!headers.has("Referer") && !headers.has("HTTP-Referer") && !headers.has("X-Title"))
    let body = init.body
    if (provider === "openrouter") {
      // Limit the full run to four batches, each under USD 0.01.
      assert.ok(requests <= 4, "Paid check allows at most four completion requests")
      assert.equal(url.href, "https://openrouter.ai/api/v1/chat/completions")
      const request = JSON.parse(body)
      assert.equal(request.model, model)
      assert.deepEqual(Object.keys(request).sort(), ["messages", "model"])
      assert.ok(Buffer.byteLength(body) <= 6000, "Paid request exceeds its input limit")
      // Even one token per input byte at the routing cap, plus 1,024
      // completion tokens, costs under USD 0.01. No tools or retries.
      body = JSON.stringify({
        ...request,
        max_tokens: 1024,
        reasoning: { enabled: false },
        provider: { allow_fallbacks: false, require_parameters: true, max_price: { prompt: 1, completion: 2 } },
      })
    } else {
      assert.equal(url.origin, "https://translate.googleapis.com")
      assert.equal(url.searchParams.get("client"), "gtx")
      assert.ok(!headers.has("Authorization"))
    }
    const response = await nativeFetch(url, { ...init, headers, body })
    if (provider === "openrouter" && response.ok) {
      const result = await response.clone().json()
      assert.equal(result.model, model)
      const usage = result.usage
      assert.ok(Number.isFinite(usage?.cost) && usage.cost >= 0, "Expected metered cost")
      cost += usage.cost
      assert.ok(cost < 0.04, "Metered cost exceeds the test ceiling")
      console.log(JSON.stringify({
        model: result.model,
        costUsd: usage.cost,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        finishReason: result.choices?.[0]?.finish_reason,
      }))
    }
    return response
  }

  const translated = await translate(article, { provider, language: "es", model, key, endpoint: "" })
  const result = parse(translated.html)
  assert.ok(translated.title.trim())
  assert.notEqual(result.body.textContent, originalText)
  assert.match(result.body.textContent, source.translatedWord)
  const markup = document => {
    const body = document.body.cloneNode(true)
    const walker = document.createTreeWalker(body, window.NodeFilter.SHOW_TEXT)
    const text = []
    while (walker.nextNode()) text.push(walker.currentNode)
    for (const node of text) node.remove()
    return body.innerHTML
  }
  assert.deepEqual(markup(result), markup(original))
  console.log(JSON.stringify({
    provider,
    url: article.url,
    requests,
    sourceCharacters: originalText.length,
    translatedCharacters: result.body.textContent.length,
    translatedTitle: translated.title,
    preservedElements: result.body.querySelectorAll("*").length,
    ...(provider === "openrouter" ? { totalCostUsd: cost } : {}),
  }))
}

try {
  await run()
} catch (error) {
  // Avoid printing provider response bodies, headers or credentials.
  console.error(error.message)
  process.exitCode = 1
} finally {
  globalThis.fetch = nativeFetch
  window.close()
}
