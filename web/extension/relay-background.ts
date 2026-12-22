import {helperAddress} from "./relay-settings.ts"
import { helperPort, relayPage, relayPort, type PublicReply } from "../relay-bridge.ts"
import { relayEligible } from "../relay.ts"

const api = (globalThis as any).browser?.runtime?.connect ? (globalThis as any).browser : (globalThis as any).chrome
const app = new URL(api.runtime.getURL("app/index.html"))
// the job page, and epub-tools as "Reading queue & books"
const pages = [app.pathname, new URL(api.runtime.getURL("tools/index.html")).pathname]

async function wait(ms: number, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const cancel = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve() }, ms)
    signal.addEventListener("abort", cancel, {once:true})
  })
}

async function timeLimit<T>(promise:Promise<T>, ms:number):Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([promise, new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined),ms)
    })])
  } finally {
    clearTimeout(timer)
  }
}

async function readPublisher(target: URL, signal: AbortSignal, existingOnly = false): Promise<PublicReply | undefined> {
  const existing = (await api.tabs.query({})).find((tab: any) => tab.url === target.href)
  if (!existing && existingOnly) return
  const tab = existing ?? await api.tabs.create({url:target.href,active:false})
  try {
    const deadline = Date.now() + (existingOnly ? 1500 : 10000)
    do {
      signal.throwIfAborted()
      try {
        const current = await timeLimit<any>(api.tabs.get(tab.id),1000)
        if (!current?.url) return
        const final = new URL(current.url)
        if (final.origin !== target.origin || !relayEligible(final)) return
        const page = await timeLimit<any>(api.tabs.sendMessage(tab.id, {action:"dala-capture", waiting:true}, {frameId:0}),1500)
        if (page?.pdfUrl) return // A PDF viewer cannot supply browser DOM text.
        if (page?.url === current.url && !page.verification && typeof page.html === "string" && page.html.length <= 1_500_000) {
          return {html:page.html,contentType:"text/html",finalUrl:page.url}
        }
      } catch { /* Wait for the content script after navigation or a verification reload. */ }
      if (!existingOnly) await wait(500, signal)
    } while (!existingOnly && Date.now() < deadline)
  } finally {
    if (!existing) await api.tabs.remove(tab.id).catch(() => {})
  }
}

api.runtime.onConnect.addListener((client: any) => {
  if (client.name !== relayPort || client.sender?.id !== api.runtime.id || !client.sender?.url) return
  const sender = new URL(client.sender.url)
  if (sender.protocol !== app.protocol || sender.host !== app.host || !pages.includes(sender.pathname)) return
  const controller = new AbortController()
  const signal = controller.signal
  let helperTab: number | undefined
  let helper: any
  let opening: Promise<any> | undefined
  let stopReason: string | undefined
  const requests = new Map<string, true>()
  const reply = (id:string, values:object) => {
    if (requests.delete(id) && !signal.aborted) client.postMessage({id,...values})
  }
  client.onDisconnect.addListener(() => {
    controller.abort()
    helper?.disconnect()
    if (helperTab !== undefined) void api.tabs.remove(helperTab).catch(() => {})
  })

  async function openHelper() {
    const address = await helperAddress(api.storage.local)
    if (!address) {
      stopReason = "disabled"
      throw new Error("Relay disabled")
    }
    signal.throwIfAborted()
    const tab = await api.tabs.create({active:true})
    helperTab = tab.id
    if (signal.aborted) {
      await api.tabs.remove(tab.id).catch(() => {})
      signal.throwIfAborted()
    }
    await api.tabs.update(tab.id,{url:address})
    for (let attempt = 0; attempt < 40; attempt++) {
      signal.throwIfAborted()
      const ready = await api.tabs.get(tab.id)
      if (ready.url === address && ready.status === "complete") {
        const connected = api.tabs.connect(tab.id, {name:helperPort,frameId:0})
        const accepted = await new Promise<boolean>(resolve => {
          const timeout = setTimeout(() => resolve(false), 500)
          connected.onDisconnect.addListener(() => { clearTimeout(timeout); resolve(false) })
          connected.onMessage.addListener((message: any) => {
            if (message.ready) { clearTimeout(timeout); resolve(true) }
            else {
              if (["declined","disabled","daily","rate","verification"].includes(message.reason)) stopReason = message.reason
              if (typeof message.id === "string") reply(message.id, {reply:message.reply,reason:message.reason})
            }
          })
        })
        if (accepted) {
          connected.onDisconnect.addListener(() => {
            stopReason ??= "declined"
            helper = undefined
            for (const id of requests.keys()) reply(id, {reason:stopReason})
          })
          return helper = connected
        }
        connected.disconnect()
      }
      await wait(250, signal)
    }
    throw new Error("The public relay page did not start.")
  }

  client.onMessage.addListener(async (message: any) => {
    const {id, url, existing, publisher, allowOpen} = message ?? {}
    if (!/^[\da-f-]{36}$/.test(id) || typeof url !== "string" || url.length > 8192 || requests.has(id)) return
    let target: URL
    try { target = new URL(url) } catch { return }
    requests.set(id, true)
    try {
      if (target.href.split("#")[0] === relayPage || !relayEligible(target)) return reply(id, {reason:"unavailable"})
      if (existing) return reply(id, {reply:await readPublisher(target, signal, true)})
      if (publisher && allowOpen) {
        const page = await readPublisher(target, signal)
        if (page) return reply(id, {reply:page})
      }
      if (stopReason) return reply(id, {reason:stopReason})
      if (!helper && !opening && !allowOpen) return reply(id, {reason:"unavailable"})
      if (!helper) opening ??= openHelper()
      const bridge = helper ?? await opening
      const address = new URL(target)
      address.hash = ""
      bridge.postMessage({id,url:address.href})
    } catch {
      stopReason ??= "unavailable"
      reply(id, {reason:stopReason})
    }
  })
})
