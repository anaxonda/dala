import { withSummary } from "./capture-summary.ts"
import { bookmarklet as buildBookmarklet, receiveCapture } from './bookmarklet.ts'
import type { Capture } from './types.ts'

/** Install from an absolute HTTP(S) shell address. The capture script ships beside this module. */
export function bookmarklet(siteUrl:string|URL):string {
  let shell: URL
  const invalid = () => Object.assign(new Error('Use an HTTP or HTTPS address for the reading app.'), {code:'url'})
  try { shell=new URL(siteUrl) } catch { throw invalid() }
  if(!/^https?:$/.test(shell.protocol) || shell.username || shell.password){
    throw invalid()
  }
  return buildBookmarklet(shell.href,new URL('./capture.js',import.meta.url))
}

/** Read or save the shell's local preference. Never touch storage on import. */
export function afterForward(choice?: "close" | "keep"): "close" | "keep" {
  if (typeof window === "undefined") return "close"
  try {
    if (choice === "keep" || choice === "close") localStorage.setItem("dala.afterForward",choice)
    return localStorage.getItem("dala.afterForward") === "keep" ? "keep" : "close"
  } catch {
    return choice ?? "close"
  }
}

/** Register on the shell page and return a function that removes its message listener. */
export function receive(
  onPage:(page:Capture)=>void|Promise<void>,
  onError?:(error:Error)=>void,
  {appName="epub-tools"}:{appName?:string}={},
):()=>void {
  if(typeof window==='undefined') return ()=>{}
  const id=new URLSearchParams(window.location.search).getAll('__dala_receive').at(-1)
  const channel = typeof BroadcastChannel === "function"
    ? new BroadcastChannel("dala:queue:" + location.pathname) : undefined
  const tab = crypto.getRandomValues(new Uint32Array(3)).join("-")
  let ownsQueue = !id
  const fail = (message:string) => onError?.(Object.assign(new Error(message), {code:"handoff"}))
  // A cross-site bookmark may open a separate receiver. Select one existing
  // queue and wait for its callback before acknowledging the publisher.
  if (channel) channel.onmessage = async ({data}) => {
    if (!ownsQueue) return
    if (data?.find) channel.postMessage({offer:tab,to:data.find})
    if (data?.to !== tab || !data.page) return
    try {
      await onPage(data.page)
      channel.postMessage({to:data.from,accepted:true})
    } catch (error) {
      channel.postMessage({to:data.from,error:String(error)})
    }
  }
  function forward(page:Capture):Promise<boolean> {
    if (!channel || ownsQueue) return Promise.resolve(false)
    const peers = channel
    return new Promise((resolve,reject) => {
      let sent = false
      const finish = (ok:boolean,error?:string) => {
        peers.removeEventListener("message",reply)
        clearTimeout(timer)
        if (error) reject(Error(error))
        else resolve(ok)
      }
      // A background queue can take a full timer tick to answer after a tab switch.
      let timer = setTimeout(()=>finish(false),1800)
      function reply({data}:MessageEvent) {
        if (data?.to !== tab) return
        if (data.offer && !sent) {
          sent = true
          clearTimeout(timer)
          timer = setTimeout(()=>finish(false),10000)
          peers.postMessage({to:data.offer,from:tab,page})
        } else if (sent && data.accepted) finish(true)
        else if (sent && data.error) finish(false,data.error)
      }
      peers.addEventListener("message",reply)
      peers.postMessage({find:tab})
    })
  }
  let closing:number|undefined
  const stop = id && receiveCapture(id,async (raw,fromOpener,story)=>{
    clearTimeout(closing)
    const page = withSummary(raw)
    if (await forward(page)) {
      const notice=document.createElement("p")
      notice.setAttribute("role","status")
      notice.textContent="Added to your open list ✓"
      document.body.prepend(notice)
      setTimeout(()=>notice.remove(),3000)
      // A matching URL alone is insufficient. Only the opening publisher's
      // handoff can close a receiver, after a different tab accepted it.
      if (fromOpener && afterForward()==="close") {
        if (story) story.opening=true
        if (story) notice.append(" · Tap the bookmarklet on "+story.hostname+" to add the article.")
        closing=window.setTimeout(()=>{
          if (ownsQueue || afterForward()!=="close") return
          if (story) story.open()
          else window.close()
        },story ? 2000 : 1000)
      }
    } else {
      await onPage(page)
      ownsQueue = true
    }
  },fail,true,appName)
  return () => { clearTimeout(closing); if (stop) stop(); channel?.close() }
}

/** Detect the extension's marker on the current page. */
export function extensionPresent():boolean {
  if (typeof document === 'undefined') return false
  const data = document.documentElement?.dataset
  return !!data?.dalaExtension || data?.dala === '1'
}

interface ExtensionInfo {
  version: string
  capabilities: string[]
}

/** The page and the extension can start in either order. This is a setup hint only. */
export function extensionInfo(timeoutMs = 500): Promise<ExtensionInfo | null> {
  if (typeof window === 'undefined' || !/^https?:$/.test(location.protocol)) return Promise.resolve(null)
  return new Promise(resolve => {
    function finish(info: ExtensionInfo | null) {
      clearTimeout(timeout)
      clearInterval(retry)
      window.removeEventListener('message', incoming)
      resolve(info)
    }
    function incoming(event: MessageEvent) {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'dala:pong') return
      const {version, capabilities} = event.data
      if (typeof version !== 'string' || !version || !Array.isArray(capabilities) ||
          !capabilities.every(item => typeof item === 'string')) return
      finish({version, capabilities})
    }
    const ping = () => window.postMessage({type:'dala:ping'}, location.origin)
    const timeout = setTimeout(() => finish(null), timeoutMs)
    const retry = setInterval(ping, 100)
    window.addEventListener('message', incoming)
    ping()
  })
}
