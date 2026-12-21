import {helperAddress} from "./relay-settings.ts"
import { binaryDataLength, helperPort, relayPage } from "../relay-bridge.ts"

const api = (globalThis as any).browser?.runtime?.onConnect ? (globalThis as any).browser : (globalThis as any).chrome
const runtime = api.runtime
const address = location.href
if (address.split("#")[0] === relayPage && window === window.top) {
  runtime.onConnect.addListener((port: any) => {
    if (port.name !== helperPort || port.sender?.id !== runtime.id || location.href !== address) return
    const outstanding = new Set<string>()
    const listener = (event: MessageEvent) => {
      if (location.href !== address || event.source !== window || event.origin !== location.origin ||
          event.data?.type !== "dala:relay-result" || !outstanding.delete(event.data.id)) return
      const {reply, reason} = event.data
      const {contentType, finalUrl, source, html, image, pdf} = reply ?? {}
      if (reply && ((typeof reply.html === "string" && reply.html.length > 5_000_000) ||
          [image,pdf].some(value => typeof value === "string" && value.length > binaryDataLength))) {
        port.postMessage({id:event.data.id, reason:"unavailable"})
        return
      }
      port.postMessage({
        id:event.data.id,
        reason:typeof reason === "string" ? reason.slice(0,32) : undefined,
        reply:reply && {
          contentType:typeof contentType === "string" ? contentType : undefined,
          finalUrl:typeof finalUrl === "string" ? finalUrl : undefined,
          source:typeof source === "string" ? source : undefined,
          html:typeof html === "string" ? html : undefined,
          image:typeof image === "string" ? image : undefined,
          pdf:typeof pdf === "string" ? pdf : undefined,
        },
      })
    }
    window.addEventListener("message", listener)
    port.onDisconnect.addListener(() => window.removeEventListener("message", listener))
    port.onMessage.addListener(({id, url}: {id:string,url:string}) => {
      if (location.href !== address || typeof id !== "string" || typeof url !== "string") return
      outstanding.add(id)
      window.postMessage({type:"dala:relay-request", id, url}, location.origin)
    })
    void helperAddress(api.storage.local).then(expected => {
      if (expected !== address || location.href !== address) return port.disconnect()
      port.postMessage({ready:true})
    }).catch(() => port.disconnect())
  })
}
