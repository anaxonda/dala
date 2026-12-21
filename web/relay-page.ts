import { relayConnection, RelayError } from "./relay.ts"
import { binaryLimit, relayPage, type PublicReply } from "./relay-bridge.ts"
import { defaultRelayConfig, validateRelayConfig } from "./relay-config.ts"

const address = location.href
if (address.split("#")[0] === relayPage && window.top === window) {
  const relayConfig = location.hash
    ? validateRelayConfig(Object.fromEntries(new URLSearchParams(location.hash.slice(1))))
    : defaultRelayConfig
  // Narrow HTTPS connections to the selected endpoint before handling requests.
  const policy = document.createElement("meta")
  policy.httpEquiv = "Content-Security-Policy"
  policy.content = "connect-src " + new URL(relayConfig.url).origin
  document.head.append(policy)
  const relay = relayConnection(relayConfig)
  const controller = new AbortController()
  const status = document.getElementById("status")!
  window.addEventListener("pagehide", () => controller.abort(), {once:true})
  window.addEventListener("message", async event => {
    if (location.href !== address || event.source !== window || event.origin !== location.origin || event.data?.type !== "dala:relay-request") return
    const {id, url} = event.data
    if (typeof id !== "string" || typeof url !== "string") return
    const send = (message: object) => window.postMessage({type:"dala:relay-result",id,...message}, location.origin)
    try {
      const response = await relay.fetchPublic(new URL(url), controller.signal)
      const contentType = response.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() ?? ""
      const source = response.headers.get("X-Relay-Source") as PublicReply["source"]
      const reply: PublicReply = {contentType, finalUrl:response.url, source}
      if (/^(?:text\/html|application\/xhtml\+xml)$/.test(contentType)) {
        reply.html = await response.text()
        if (reply.html.length > 5_000_000) throw new RelayError("unavailable")
      } else if (/^image\/[\w.+-]+$/.test(contentType) || contentType === "application/pdf") {
        const data = await readBinary(response, contentType)
        if (contentType === "application/pdf") reply.pdf = data
        else reply.image = data
      } else throw new RelayError("unavailable")
      send({reply})
      status.textContent = "The Dala extension is preparing your book."
    } catch (error) {
      const reason = error instanceof RelayError ? error.code.slice(6) : "unavailable"
      send({reason})
      status.textContent = error instanceof RelayError ? error.message : "The relay could not read this public URL."
    }
  })
}

async function readBinary(response: Response, type: string): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader || Number(response.headers.get("Content-Length")) > binaryLimit) {
    void reader?.cancel().catch(() => {})
    throw new RelayError("unavailable")
  }
  const chunks: ArrayBuffer[] = []
  let total = 0
  try {
    for (;;) {
      const {value,done} = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > binaryLimit) throw new RelayError("unavailable")
      chunks.push(value.slice().buffer)
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return new Promise<string>((resolve,reject) => {
    const file = new FileReader()
    file.onload = () => resolve(String(file.result))
    file.onerror = reject
    file.readAsDataURL(new Blob(chunks, {type}))
  })
}
