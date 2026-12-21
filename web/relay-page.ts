import { relayConnection, RelayError } from "./relay.ts"
import { relayPage, type PublicReply } from "./relay-bridge.ts"
import { relayConfig } from "./relay-config.ts"

if (location.href === relayPage && relayConfig.url && relayConfig.turnstileSiteKey) {
  const relay = relayConnection(relayConfig)
  const controller = new AbortController()
  const status = document.getElementById("status")!
  window.addEventListener("pagehide", () => controller.abort(), {once:true})
  window.addEventListener("message", async event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== "dala:relay-request") return
    const {id, url} = event.data
    if (typeof id !== "string" || typeof url !== "string") return
    const send = (message: object) => window.postMessage({type:"dala:relay-result",id,...message}, location.origin)
    try {
      const response = await relay.fetchPublic(new URL(url), controller.signal)
      const contentType = response.headers.get("Content-Type")?.split(";")[0] ?? ""
      const source = response.headers.get("X-Relay-Source") as PublicReply["source"]
      const reply: PublicReply = {contentType, finalUrl:response.url, source}
      if (/^(?:text\/html|application\/xhtml\+xml)$/.test(contentType)) {
        reply.html = await response.text()
        if (reply.html.length > 5_000_000) throw new RelayError("unavailable")
      } else if (/^image\/[\w.+-]+$/.test(contentType)) {
        const blob = await response.blob()
        if (blob.size > 10_000_000) throw new RelayError("unavailable")
        reply.image = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = reject
          reader.readAsDataURL(blob)
        })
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
