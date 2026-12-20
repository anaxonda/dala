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
  return typeof document!=='undefined' && document.documentElement?.dataset.dala==='1'
}
