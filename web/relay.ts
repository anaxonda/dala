type RelayFetcher = (address: string, init?: RequestInit) => Promise<Response>
const interactiveFetchers = new WeakMap<RelayFetcher, Copy>()

/** Marks a fetcher that may wait for a person, so the usual 20 seconds don't apply. */
export function interactive(fetcher: RelayFetcher, copy: Copy) {
  interactiveFetchers.set(fetcher, copy)
  return fetcher
}

export function relayAdvice(fetcher?: (address: string, init: RequestInit) => Promise<Response>) {
  const copy = fetcher && interactiveFetchers.get(fetcher as RelayFetcher)
  if (copy?.appName || copy?.addHint) return advice(copy)
}

export function isRelayFetcher(fetcher: (address: string, init: RequestInit) => Promise<Response>) {
  return interactiveFetchers.has(fetcher as RelayFetcher)
}

const challengeOrigin = "https://challenges.cloudflare.com"

interface Turnstile {
  render(node: HTMLElement, options: {
    sitekey: string
    action: string
    appearance?: "interaction-only"
    "before-interactive-callback"?: () => void
    "after-interactive-callback"?: () => void
    callback: (token: string) => void
    "error-callback": () => void
  }): string
  remove(id: string): void
}

export interface RelaySource {
  url: string
  finalUrl: string
  timestamp: string
}

interface RelayOptions {
  url: string
  turnstileSiteKey: string
  consented?: boolean
  appName?: string
  addHint?: string
  onSource?: (source: RelaySource) => void
  onError?: (error: RelayError) => void
}

type Copy = Pick<RelayOptions, "appName" | "addHint">

function advice(copy: Copy) {
  return copy.addHint?.trim() || "Open the page and use Add to " + (copy.appName?.trim() || "Dala") + "."
}

const messages: Record<string, string> = {
  daily: "The public relay has reached its daily limit. Try tomorrow (UTC).",
  rate: "The public relay is busy. Try again in a minute.",
  disabled: "The public relay is unavailable.",
  declined: "Public relay skipped.",
  session: "The public relay session expired. Try again.",
  verification: "Could not complete public relay verification. Try again.",
  unavailable: "The public relay could not read a public copy.",
}

export class RelayError extends Error {
  readonly code: string
  constructor(reason: string, copy: Copy = {}) {
    const message = Object.hasOwn(messages, reason) ? messages[reason] : messages.unavailable
    super(reason === "session" ? message : message + " " + advice(copy))
    this.code = "relay-" + reason
  }
}

let provider: Promise<Turnstile> | undefined
function turnstile() {
  return provider ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script")
    const fail = () => {
      clearTimeout(timeout)
      script.remove()
      reject(new RelayError("verification"))
    }
    const timeout = setTimeout(fail, 15000)
    script.src = challengeOrigin + "/turnstile/v0/api.js?render=explicit"
    script.referrerPolicy = "no-referrer"
    script.onerror = fail
    script.onload = () => {
      const api = (globalThis as typeof globalThis & {turnstile?: Turnstile}).turnstile
      if (!api) return fail()
      clearTimeout(timeout)
      resolve(api)
    }
    document.head.append(script)
  }).catch(error => {
    provider = undefined
    throw error
  })
}

function verify(sitekey: string, signal: AbortSignal, consented: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    if (typeof globalThis.document === "undefined") throw new RelayError("verification")
    const dialog = document.createElement("dialog")
    dialog.setAttribute("aria-label", consented ? "Browser verification" : "Use the public page relay")
    const notice = document.createElement("p")
    notice.textContent = "This link could not be read directly. The public relay receives page, PDF and image URLs it fetches, including query strings. It may ask the Internet Archive for a copy. Cloudflare checks your browser. Use the relay only for public links."
    const allow = document.createElement("button")
    allow.textContent = "Use public relay"
    const cancel = document.createElement("button")
    cancel.textContent = "Skip relay"
    const widget = document.createElement("div")
    widget.setAttribute("aria-live", "polite")
    if (consented) dialog.append(widget)
    else dialog.append(notice, widget, allow, " ", cancel)
    let rendered: {api: Turnstile, id: string} | undefined
    let settled = false
    const stop = () => finish(undefined, signal.reason)
    function finish(token?: string, error = new RelayError("declined")) {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal.removeEventListener("abort", stop)
      rendered?.api.remove(rendered.id)
      dialog.remove()
      if (token) resolve(token)
      else reject(error)
    }
    const timeout = setTimeout(() => finish(undefined, new RelayError("verification")), 5 * 60 * 1000)
    signal.addEventListener("abort", stop, {once: true})
    cancel.onclick = () => finish()
    dialog.oncancel = event => { event.preventDefault(); finish() }
    function show() {
      if (settled || dialog.open) return
      try { dialog.showModal() }
      catch { finish(undefined, new RelayError("verification")) }
    }
    async function check() {
      allow.disabled = true
      widget.textContent = "Loading browser verification…"
      try {
        const api = await turnstile()
        if (settled) return
        widget.textContent = ""
        const id = api.render(widget, {
          sitekey, action: "dala_relay",
          ...(consented ? {
            appearance: "interaction-only" as const,
            "before-interactive-callback": show,
            "after-interactive-callback": () => { if (dialog.open) dialog.close() },
          } : {}),
          callback: token => finish(token),
          "error-callback": () => finish(undefined, new RelayError("verification")),
        })
        if (settled) api.remove(id)
        else rendered = {api, id}
      } catch {
        finish(undefined, new RelayError("verification"))
      }
    }
    document.body.append(dialog)
    if (consented) void check()
    else {
      allow.onclick = check
      show()
    }
  })
}

export function relayEligible(url: URL) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "")
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
      !host.includes(".") || /^[\d.]+$/.test(host) ||
      /\.(?:localhost|local|internal|lan|home|test|invalid|example|onion)$/.test(host)) return false
  if (/(?:^|\.)(?:hn\.algolia\.com|hacker-news\.firebaseio\.com|archive\.org|googleapis\.com|openrouter\.ai|api\.openai\.com)$/.test(host) ||
      /(?:^|\/)(?:api|rest\.php|wp-json|youtubei|login|logout|auth|oauth|account|private)(?:\/|$)|\.json$/i.test(url.pathname)) return false
  return ![...url.searchParams.keys()].some(key =>
    /token|key|signature|credential|secret|password|session|auth|^sig$|^code$/i.test(key))
}

export async function blockedResponse(response: Response) {
  if ([403, 429, 503].includes(response.status)) return true
  if (!response.ok || !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type") ?? "")) return false
  // Read only the head of the document to identify common browser check pages.
  const reader = response.clone().body?.getReader()
  if (!reader) return false
  const decoder = new TextDecoder()
  let head = ""
  try {
    while (head.length < 8192 && !/<\/head>/i.test(head)) {
      const {value, done} = await reader.read()
      if (done) break
      head += decoder.decode(value, {stream: true})
    }
    return /<title>\s*(?:just a moment|attention required|access denied|forbidden|request blocked|checking your browser|verify you are human)\b|\/cdn-cgi\/challenge-platform\//i.test(head.slice(0, 8192))
  } finally {
    void reader.cancel().catch(() => {})
  }
}

const timeout = (signal?: AbortSignal | null) => signal
  ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000)

/** Create a fetcher for anonymous public pages and media in a browser window. */
export function relayConnection(options: RelayOptions) {
  const {url, turnstileSiteKey, onSource, onError, consented} = options
  const endpoint = new URL(url)
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new TypeError("The public relay requires an HTTPS endpoint.")
  }
  const sessionUrl = new URL("session", endpoint.href.endsWith("/") ? endpoint.href : endpoint.href + "/")
  let session: {token: string, expires: number} | undefined
  let pending: {signal: AbortSignal, promise: Promise<{token: string, expires: number}>} | undefined
  const stopByJob = new WeakMap<AbortSignal, RelayError>()

  async function authorize(signal: AbortSignal) {
    if (session && session.expires > Date.now() + 1000) return session
    if (!pending || pending.signal.aborted) {
      const promise = (async () => {
        const proof = await verify(turnstileSiteKey, signal, consented === true)
        const response = await fetch(sessionUrl, {
          headers: {Authorization: "Bearer " + proof},
          credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: timeout(signal),
        })
        if (!response.ok) throw new RelayError(response.headers.get("X-Relay-Error") ?? "verification")
        const value = await response.json()
        if (typeof value?.token !== "string" || !value.token || !Number.isFinite(value.expires) || value.expires <= Date.now()) {
          throw new RelayError("session")
        }
        return session = {token: value.token, expires: value.expires}
      })()
      pending = {signal, promise}
      void promise.finally(() => { if (pending?.promise === promise) pending = undefined }).catch(() => {})
    }
    return pending.promise
  }

  const fetchPublic = async (target: URL, signal: AbortSignal): Promise<Response> => {
    if (!relayEligible(target) || target.origin === endpoint.origin) throw new RelayError("unavailable", options)
    signal.throwIfAborted()
    if (stopByJob.has(signal)) throw stopByJob.get(signal)
    target.hash = ""
    const relayUrl = new URL(endpoint)
    relayUrl.searchParams.set("url", target.href)
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const grant = await authorize(signal)
        const response = await fetch(relayUrl, {
          headers: {Authorization: "Bearer " + grant.token},
          credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: timeout(signal),
        })
        const reason = response.headers.get("X-Relay-Error")
        if (response.status === 401 && reason === "session" && attempt === 0) {
          if (session === grant) session = undefined
          void response.body?.cancel().catch(() => {})
          continue
        }
        if (reason || !response.ok) {
          void response.body?.cancel().catch(() => {})
          throw new RelayError(reason ?? "unavailable")
        }
        const reported = response.headers.get("X-Relay-Final")
        let finalUrl = target.href
        if (reported) {
          const final = new URL(reported)
          if (relayEligible(final)) finalUrl = final.href
        }
        Object.defineProperties(response, {
          url: {value: finalUrl},
          redirected: {value: finalUrl !== target.href},
        })
        const timestamp = /^wayback;(\d{14})$/.exec(response.headers.get("X-Relay-Source") ?? "")?.[1]
        if (timestamp) onSource?.({url: target.href, finalUrl, timestamp})
        return response
      }
    } catch (error) {
      signal.throwIfAborted()
      const failure = new RelayError(error instanceof RelayError ? error.code.slice("relay-".length) : "unavailable", options)
      onError?.(failure)
      if (["relay-daily", "relay-rate", "relay-disabled", "relay-declined", "relay-verification"].includes(failure.code)) {
        stopByJob.set(signal, failure)
      }
      throw failure
    }
    throw new RelayError("session")
  }
  const fetcher = async (address: string, init: RequestInit = {}): Promise<Response> => {
    const target = new URL(address)
    const signal = init.signal ?? new AbortController().signal
    signal.throwIfAborted()
    const canRelay = relayEligible(target) && target.origin !== endpoint.origin &&
      (!init.method || init.method.toUpperCase() === "GET") && !init.body &&
      init.credentials !== "include" && ![...new Headers(init.headers).keys()].length &&
      typeof globalThis.document !== "undefined" && !/^(?:moz|chrome)-extension:$/.test(location.protocol)
    let direct: Response | undefined
    try {
      direct = await fetch(target, {...init, signal: timeout(signal), credentials: "omit", referrerPolicy: "no-referrer"})
      if (!canRelay || !await blockedResponse(direct)) return direct
    } catch (error) {
      if (!canRelay) throw error
    }
    void direct?.body?.cancel().catch(() => {})
    signal.throwIfAborted()
    return fetchPublic(target, signal)
  }
  return {fetcher, fetchPublic}
}

export function relay(options: RelayOptions) {
  const {fetcher} = relayConnection(options)
  interactiveFetchers.set(fetcher, {appName: options.appName, addHint: options.addHint})
  return fetcher
}
