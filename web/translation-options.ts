import { clearTranslationCache, providerForKey, testTranslation } from "./translate.ts"
import type { LlmProvider, TranslationDisplay, TranslationOptions, TranslationScope } from "./translate.ts"

export interface PopupTranslationSettings {
  summary?: boolean
  translation_enabled?: boolean
  translation_provider?: string
  translation_target_lang?: string
  translation_source_lang?: string
  translation_display?: string
  translation_scope?: string
  translation_glossary?: string
  translation_cache?: boolean
  llm_provider?: string
  llm_model?: string
  llm_api_key?: string
}

export interface AnthropicSettings {
  enabled?: boolean
  model?: string
  key?: string
}

export const defaultAnthropicModel = "claude-haiku-5-5"

const defaultModels: Record<LlmProvider, string> = {
  OpenRouter: "deepseek/deepseek-v4-flash-0731",
  OpenAI: "gpt-6-luna",
  Gemini: "gemini-3.5-flash-lite",
  Anthropic: defaultAnthropicModel,
  Local: "",
}

function languageCode(value: string) {
  const language = value.trim()
  if (!language || /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(language) || language === "auto") return language
  const names = new Intl.DisplayNames(["en"], { type: "language" })
  for (let a = 97; a <= 122; a++) {
    for (let b = 97; b <= 122; b++) {
      const code = String.fromCharCode(a, b)
      if (names.of(code)?.toLowerCase() === language.toLowerCase()) return code
    }
  }
  return language
}

export function translationOptionsFromPopup(settings: PopupTranslationSettings = {}, anthropic?: AnthropicSettings) {
  const selected = settings.llm_provider?.toLowerCase() ?? "auto"
  const model = settings.llm_model ?? ""
  const key = settings.llm_api_key?.trim() ?? ""
  const keyProvider = providerForKey(key)
  const inferred = (keyProvider === "Anthropic" ? undefined : keyProvider) ??
    (model.startsWith("gemini-") ? "Gemini" : model.startsWith("gpt-") ? "OpenAI" : "OpenRouter")
  const directAnthropic = Boolean(anthropic && (anthropic.enabled || selected === "anthropic"))
  const llmProvider = directAnthropic ? "Anthropic" : (Object.keys(defaultModels) as LlmProvider[])
    .find(provider => provider !== "Anthropic" && provider.toLowerCase() === selected) ?? inferred
  const aiModel = directAnthropic ? (selected === "anthropic" && model) || anthropic?.model?.trim() : model
  const mode = settings.translation_provider
  const displays: TranslationDisplay[] = ["underneath", "side_by_side", "popup_footnote", "replace"]
  const scopes: TranslationScope[] = ["article-captions", "article", "all-readable"]
  const translation: TranslationOptions = {
    provider: settings.translation_enabled ? mode === "google" ? "google" : llmProvider : "",
    llmProvider,
    fallback: mode === "llm-google",
    language: languageCode(settings.translation_target_lang || ""),
    sourceLanguage: languageCode(settings.translation_source_lang || "auto"),
    display: displays.find(value => value === settings.translation_display) ?? "underneath",
    scope: scopes.find(value => value === settings.translation_scope) ?? "article-captions",
    glossary: settings.translation_glossary ?? "",
    cache: settings.translation_cache ?? false,
    model: aiModel || defaultModels[llmProvider],
    key: directAnthropic ? anthropic?.key?.trim() ?? "" : keyProvider && llmProvider !== keyProvider ? "" : key,
    endpoint: "",
  }
  return { translation, summary: Boolean(settings.summary) }
}

export function mountTranslationOptions(
  container: HTMLElement,
  status: (message: string) => void,
  settings?: PopupTranslationSettings,
  anthropic?: AnthropicSettings,
) {
  const initial = translationOptionsFromPopup(settings, anthropic)
  container.innerHTML = `
    <details>
      <summary>Translation and AI summary</summary>
      <label><input id="ai-summary" type="checkbox"> Add an AI summary</label>
      <label>Translation
        <select id="translation">
          <option value="">Keep original</option>
          <option value="llm">AI translation</option>
          <option value="llm-google">AI, with Google Translate as a backup</option>
          <option value="google">Google Translate</option>
        </select>
      </label>
      <div id="languages" hidden>
        <label>Translate to <input id="language" autocomplete="off" placeholder="Spanish or es"></label>
        <label>Translate from <input id="source-language" autocomplete="off" placeholder="Auto-detect"></label>
        <label>Show translation
          <select id="translation-display">
            <option value="underneath">Under the original</option>
            <option value="side_by_side">Side by side</option>
            <option value="popup_footnote">In footnotes</option>
            <option value="replace">Replace the original</option>
          </select>
        </label>
        <label>Translate
          <select id="translation-scope">
            <option value="article-captions">Text and captions</option>
            <option value="article">Text only</option>
            <option value="all-readable">All readable text</option>
          </select>
        </label>
        <label>Glossary <textarea id="translation-glossary" rows="2" placeholder="One term per line, like source=translation"></textarea></label>
        <label><input id="translation-cache" type="checkbox"> Save translations for reuse</label>
        <button class="secondary" id="test-translation" type="button">Test translation</button>
      </div>
      <div id="llm" hidden>
        <label>AI service
          <select id="llm-provider"><option>OpenRouter</option><option>OpenAI</option><option>Gemini</option><option>Local</option>${anthropic ? "<option>Anthropic</option>" : ""}</select>
        </label>
        <label>Model <input id="model" autocomplete="off"></label>
        <label id="key-field">API key <input id="key" type="password" autocomplete="off"></label>
        <p id="anthropic-key-help" hidden>Manage your Anthropic API key in the extension’s settings.</p>
        <label id="local" hidden>Local API address <input id="endpoint" type="url" placeholder="http://localhost:11434/v1"></label>
      </div>
      <p id="translation-privacy" hidden>Article text is sent to the chosen service. New API keys stay in this tab.</p>
      <button class="secondary" id="clear-translation-cache" type="button">Clear saved translations</button>
    </details>
  `
  const find = <T extends HTMLElement>(id: string) => container.querySelector<T>("#" + id)!
  const field = (id: string) => find<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(id)
  const checked = (id: string) => find<HTMLInputElement>(id).checked
  const mode = field("translation")
  const llm = field("llm-provider")
  const summaryField = find<HTMLInputElement>("ai-summary")
  const key = field("key")
  const model = field("model")
  mode.value = initial.translation.provider
    ? initial.translation.provider === "google" ? "google" : (initial.translation.fallback ? "llm-google" : "llm")
    : ""
  llm.value = initial.translation.llmProvider ?? "OpenRouter"
  summaryField.checked = initial.summary
  field("language").value = initial.translation.language
  field("source-language").value = initial.translation.sourceLanguage === "auto" ? "" : initial.translation.sourceLanguage ?? ""
  field("translation-display").value = initial.translation.display ?? "underneath"
  field("translation-scope").value = initial.translation.scope ?? "article-captions"
  field("translation-glossary").value = initial.translation.glossary ?? ""
  find<HTMLInputElement>("translation-cache").checked = initial.translation.cache ?? false
  key.value = initial.translation.llmProvider === "Anthropic" ? "" : initial.translation.key
  model.value = initial.translation.model
  field("endpoint").value = initial.translation.endpoint

  function read() {
    const translation: TranslationOptions = {
      provider: mode.value === "google" ? "google" : mode.value ? llm.value : "",
      llmProvider: llm.value as LlmProvider,
      fallback: mode.value === "llm-google",
      language: languageCode(field("language").value),
      sourceLanguage: languageCode(field("source-language").value) || "auto",
      display: field("translation-display").value as TranslationDisplay,
      scope: field("translation-scope").value as TranslationScope,
      glossary: field("translation-glossary").value,
      cache: checked("translation-cache"),
      model: model.value,
      key: llm.value === "Anthropic" ? anthropic?.key?.trim() ?? "" : key.value,
      endpoint: field("endpoint").value,
    }
    return { translation, summary: summaryField.checked }
  }
  function render() {
    find("languages").hidden = !mode.value
    find("llm").hidden = !summaryField.checked && (!mode.value || mode.value === "google")
    find("local").hidden = llm.value !== "Local"
    find("key-field").hidden = llm.value === "Anthropic"
    find("anthropic-key-help").hidden = llm.value !== "Anthropic"
    find("translation-privacy").hidden = !mode.value && !summaryField.checked
  }
  llm.onchange = () => {
    key.value = ""
    model.value = llm.value === "Anthropic" && anthropic?.model?.trim() || defaultModels[llm.value as LlmProvider]
    render()
  }
  mode.onchange = render
  summaryField.onchange = render
  const test = find<HTMLButtonElement>("test-translation")
  test.onclick = async () => {
    test.disabled = true
    try {
      status("Testing translation…")
      status(await testTranslation(read().translation))
    } catch (error) {
      status(error instanceof Error ? error.message : String(error))
    } finally {
      test.disabled = false
    }
  }
  find("clear-translation-cache").onclick = () => {
    try {
      clearTranslationCache()
      status("Saved translations cleared.")
    } catch {
      status("Could not clear saved translations.")
    }
  }
  render()
  return read
}
