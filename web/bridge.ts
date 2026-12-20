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

/** Register on the shell page and return a function that removes its message listener. */
export function receive(
  onPage:(page:Capture)=>void|Promise<void>,
  onError?:(error:Error)=>void,
):()=>void {
  if(typeof window==='undefined') return ()=>{}
  const id=new URLSearchParams(window.location.search).getAll('__dala_receive').at(-1)
  if(!id) return ()=>{}
  return receiveCapture(id,page=>onPage(withSummary(page)),message=>onError?.(Object.assign(new Error(message), {code:'handoff'})))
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
