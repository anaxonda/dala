import {binaryDataLength, binaryLimit, relayPort, type PublicReply} from "./relay-bridge.ts"
import {blockedResponse, RelayError, relayEligible} from "./relay.ts"

interface Input {
  includeCookies: boolean
  openBlocked: boolean
  image: boolean
  primary: boolean
  signal: AbortSignal
  onRelayError?: (error: RelayError) => void
}

function extensionRequest(signal: AbortSignal) {
  const runtime = (globalThis as any).browser?.runtime?.connect ?
    (globalThis as any).browser.runtime : (globalThis as any).chrome?.runtime
  let port: any
  let heartbeat: ReturnType<typeof setInterval> | undefined
  const handlers = new Map<string, (result?: {reply?: PublicReply, reason?: string}) => void>()
  function close() {
    for (const handler of handlers.values()) handler()
    handlers.clear()
    clearInterval(heartbeat)
    port = undefined
  }
  signal.addEventListener("abort", () => { port?.disconnect(); close() }, {once:true})
  return async (url: string, existing: boolean, publisher: boolean, allowOpen: boolean) => {
    signal.throwIfAborted()
    if (!port && (!runtime || (!existing && !allowOpen))) return
    if (!port) {
      port = runtime.connect({name:relayPort})
      port.onDisconnect.addListener(close)
      // Keep an MV3 worker alive while the user verifies in the Pages tab.
      heartbeat = setInterval(() => {
        try { port?.postMessage({ping:true}) }
        catch { close() }
      }, 15000)
      port.onMessage.addListener((message: any) => {
        handlers.get(message.id)?.(message)
      })
    }
    return new Promise<{reply?: PublicReply, reason?: string} | undefined>(resolve => {
      const id = crypto.randomUUID()
      const timer = setTimeout(() => complete(), 6 * 60 * 1000)
      function complete(result?: {reply?: PublicReply, reason?: string}) {
        clearTimeout(timer)
        handlers.delete(id)
        resolve(result)
      }
      handlers.set(id, complete)
      try { port.postMessage({id, url, existing, publisher, allowOpen}) }
      catch { complete() }
    })
  }
}

const connections = new WeakMap<AbortSignal, ReturnType<typeof extensionRequest>>()

async function unpack(reply: PublicReply, original: URL) {
  const {html,image,pdf,contentType,source} = reply
  const url = new URL(reply.finalUrl)
  if (!relayEligible(url)) throw new RelayError("unavailable")
  const headers: Record<string,string> = {"Content-Type":contentType}
  if (source === "live" || /^wayback;\d{14}$/.test(source ?? "")) headers["X-Relay-Source"] = source!
  const binary = contentType === "application/pdf" ? pdf : image
  let body: BodyInit
  if (typeof html === "string" && html.length <= 5_000_000 && /^(?:text\/html|application\/xhtml\+xml)$/.test(contentType)) {
    body = html
  } else if (typeof binary === "string" && binary.length <= binaryDataLength &&
             (contentType === "application/pdf" || /^image\/[\w.+-]+$/.test(contentType)) &&
             binary.startsWith("data:"+contentType+";base64,")) {
    const bytes = atob(binary.slice(binary.indexOf(",")+1))
    if (bytes.length > binaryLimit) throw new RelayError("unavailable")
    body = Uint8Array.from(bytes, char => char.charCodeAt(0))
  } else throw new RelayError("unavailable")
  const response = new Response(body,{headers})
  Object.defineProperties(response, {
    url: {value:url.href}, redirected: {value:original.href!==url.href},
  })
  return response
}

export async function extensionNetwork(address: string, options: Input): Promise<Response> {
  const {signal, primary, image, includeCookies, openBlocked, onRelayError} = options
  const url = new URL(address)
  const eligible = relayEligible(url)
  let request = connections.get(signal)
  if (!request) connections.set(signal, request = extensionRequest(signal))
  if (primary && eligible) {
    const found = await request(url.href, true, false, false)
    if (found?.reply) return unpack(found.reply,url)
  }

  let direct: Response | undefined
  let failure: unknown
  try {
    direct = await fetch(url, {credentials:includeCookies?"include":"omit",
      signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),referrerPolicy:"no-referrer"})
    if (!eligible || !(direct.status === 401 || await blockedResponse(direct))) return direct
  } catch (error) {
    failure = error
  }
  signal.throwIfAborted()
  if (eligible && openBlocked) {
    const result = await request(url.href, false, !image, !image)
    signal.throwIfAborted()
    if (result?.reply) {
      void direct?.body?.cancel().catch(() => {})
      return unpack(result.reply,url)
    }
    if (result?.reason) onRelayError?.(new RelayError(result.reason))
  }
  if (direct) return direct
  throw failure ?? new RelayError("unavailable")
}
