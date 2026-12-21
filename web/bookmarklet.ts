import { verificationAdvice, verificationPending } from "./verification.ts"
import { storyTarget } from "./linked.ts"
import { storyTab } from "./story-tab.ts"
import { pdfDocumentUrl } from "./pdf-source.ts"
import type { Capture } from './types.ts'

// This function is serialized as the installed bookmark. Keep its handoff
// compatible with future capture.js releases and the existing extension bridge.
function loadCapture(offer:typeof storyTab, pending:typeof verificationPending, pdf:typeof pdfDocumentUrl, advice:string, site:string, asset?:string) {
  // The publisher may block capture.js or isolate the tab from its opener.
  // Show the advice here before reserving a popup or copying any challenge.
  document.querySelector('[data-dala-check]')?.remove()
  if(pending()){
    const note=document.createElement('p')
    note.setAttribute('role','alert')
    note.setAttribute('data-dala-check','')
    note.style.cssText='position:fixed;z-index:2147483647;top:0;left:0;right:0;background:white;color:black;font:16px system-ui;padding:12px'
    note.textContent=advice
    document.body.prepend(note)
    setTimeout(()=>note.remove(),10000)
    return
  }
  const root=document.documentElement
  const id=crypto.getRandomValues(new Uint32Array(3)).join('-')
  function listen(tab:Window, origin:string, handler:(data:{ok?:boolean})=>void) {
    addEventListener('message',function reply(e){
      if(e.source===tab && e.origin===origin && (e.data?.ready===id || e.data?.id===id && e.data.type==='dala:added')){
        removeEventListener('message',reply)
        handler(e.data)
      }
    })
  }
  if(!asset && root.dataset.dala==='1'){
    const fail=()=>alert('Dala could not add this page.')
    const timer=setTimeout(fail,10000)
    listen(window,location.origin,data=>{
      clearTimeout(timer)
      if(!data.ok) fail()
    })
    return postMessage({type:'dala:add',id},location.origin)
  }
  const script=document.createElement('script') as HTMLScriptElement & {dalaTab?:Window|null; storyPanel?:HTMLElement}
  // Reserve the receiver before loading scripts or waiting on any network.
  // Keep the first popup for the queue if only one is allowed per gesture.
  const tabName=asset?'_blank':'dala'
  try { script.dalaTab=open('',tabName) } catch { script.dalaTab=null }
  try { if(!pdf(document,location.href)) script.storyPanel=offer(script.dalaTab) } catch { /* Still transfer the thread. */ }
  try {
    const held=script.dalaTab
    if(held?.location.href==='about:blank') held.document.body.textContent='Receiving…'
  } catch { /* An existing queue can be cross-origin. */ }
  function fallback() {
    function send(retry=false) {
      const receiver=new URL(asset?site:site+'index.html')
      if(asset) receiver.search+=(receiver.search?'&':'?')+'__dala_receive='+id
      else receiver.searchParams.set('receive',id)
      const held=script.dalaTab
      const tab=held && !held.closed ? held : retry && open('',tabName)
      if(!tab) return
      const target=receiver.origin
      const ping=setInterval(()=>{if(!tab.closed) tab.postMessage({probe:id},target)},300)
      setTimeout(()=>clearInterval(ping),60000)
      listen(tab,target,async ()=>{
        clearInterval(ping)
        const pdfUrl=pdf(document,location.href)
        if(pdfUrl){
          tab.postMessage({id,page:{url:pdfUrl,via:'bookmarklet',pdfUrl:true}},target)
          return
        }
        if(location.hostname.endsWith('.wikipedia.org') && root.querySelector('.geo-inline')){
          for(let i=0;i<20 && !root.querySelector('.wmamapbutton');i++) await new Promise(r=>setTimeout(r,150))
        }
        const clone=root.cloneNode(true) as Element
        clone.querySelectorAll('input,textarea,script,iframe,[data-dala-open]').forEach(node=>node.remove())
        // When external scripts are blocked the receiver cannot refetch even
        // public same-origin pictures unless the publisher also allows CORS.
        const images:Record<string,string>={}
        const signal=AbortSignal.timeout(5000)
        let left=12e6
        for(const img of Array.from(clone.querySelectorAll('article img,main img')).slice(0,24)){
          const src=(img as HTMLImageElement).src
          if(!src.startsWith(location.origin+'/') || images[src] || signal.aborted) continue
          try{
            const r=await fetch(src,{signal,credentials:'omit',redirect:'error'})
            if(!r.ok || !r.headers.get('content-type')?.startsWith('image/') || Number(r.headers.get('content-length'))>left) continue
            const blob=await r.blob()
            if((left-=blob.size)<0) break
            const reader=new FileReader()
            reader.readAsDataURL(blob)
            await new Promise(resolve=>reader.onloadend=resolve)
            if(reader.result) images[src]=String(reader.result)
          }catch{}
        }
        const panel=script.storyPanel
        tab.postMessage({id,openStory:panel?.isConnected && panel.dataset.dalaOpen,page:{url:location.href,html:clone.outerHTML,images}},target)
      })
      tab.location.replace(receiver.href)
      return true
    }
    if(send()) return
    const button=document.createElement('button')
    button.textContent=asset?'Add to epub-tools':'Add to Dala'
    button.onclick=()=>{if(send(true)) button.remove()}
    document.body.prepend(button)
  }
  script.onerror=fallback
  script.referrerPolicy='no-referrer'
  try{
    if(asset) script.dataset.dalaTarget=site
    script.src=asset ?? site+'capture.js'
    root.append(script)
  }catch{fallback()}
}

export function bookmarklet(site:string, asset?:URL){
  const args=asset?[site,asset.href]:[new URL('.',site).href]
  const script='void ('+loadCapture.toString()+')('+storyTab.toString()+','+verificationPending.toString()+','+pdfDocumentUrl.toString()+','+[verificationAdvice,...args].map(arg=>JSON.stringify(arg)).join(',')+')'
  // Keep the bookmark compact while protecting URL delimiters and stripped whitespace.
  return 'javascript:'+script.replace(/[?#%\t\r\n]/g,encodeURIComponent)
}

export function receiveCapture(
  id:string,
  add:(page:Capture,fromOpener:boolean,story?:ReturnType<typeof forwardedStory>)=>void|Promise<void>,
  status:(message:string)=>void,
  reusable=false,
){
  let initialized=false
  let cancelled=false
  let pending:{id:string;source:MessageEventSource;origin:string}|undefined

  async function incoming(e:MessageEvent){
    if(!e.source || !/^https?:\/\//.test(e.origin)) return
    const source=e.source as Window
    if(source===opener && e.data?.cancelStory===true) {
      cancelled=true
      return
    }
    if(typeof e.data?.probe==='string'){
      if((initialized && !reusable) || (!initialized && e.data.probe!==id)) return
      pending={id:e.data.probe,source,origin:e.origin}
      source.postMessage({ready:pending.id},e.origin)
      return
    }
    if(!e.data?.page) return
    const matchesProbe=pending && e.data.id===pending.id && source===pending.source && e.origin===pending.origin
    const fromOpener=!initialized && source===opener && e.data.id===id
    if(!matchesProbe && !fromOpener) return
    initialized=true
    pending=undefined
    try{
      const {page}=e.data
      const address=new URL(page.url)
      const pdf=page.pdfUrl===true && /^https?:$/.test(address.protocol) && !address.username && !address.password
      if(!pdf && (address.origin!==e.origin || typeof page.html!=='string')) throw Error('Invalid page capture.')
      const missing=page.missing ?? e.data.missing // Existing bookmarks send this outside the page.
      const via=page.via==='extension'?'extension':'bookmarklet'
      const capture:Capture=pdf ? {url:address.href,via,pdfUrl:true} : {
        url:page.url,html:page.html,images:page.images,responses:page.responses,via,
        missing:Number.isSafeInteger(missing) && missing>0 ? missing : 0
      }
      const story=fromOpener && typeof e.data.openStory==="string"
        ? forwardedStory(capture,e.data.openStory,()=>cancelled) : undefined
      await add(capture,fromOpener,story)
      source.postMessage({received:e.data.id},e.origin)
    } catch(e){status(String(e))}
  }
  addEventListener('message',incoming)
  if (opener) opener.postMessage({ready:id},'*')
  else status(reusable
    ? 'This site blocked the bookmark. In the article tab, choose Save page for Dala. Then choose Open file under My books and select the .dala file.'
    : 'This site blocked the bookmark. Use the Dala extension to save the page.')
  return ()=>removeEventListener('message',incoming)
}

// Some mobile browsers allow just one popup per tap. Reuse only a new,
// disposable receiver after the other queue has acknowledged the thread.
// Never let a message supply an arbitrary destination on the shell origin.
function forwardedStory(page:Capture, requested:string, cancelled:()=>boolean) {
  if (!requested || page.via !== "bookmarklet" || !opener) return
  const source=new URL(page.url)
  if (source.protocol!=="https:" || requested!==storyTarget(page)) return
  const target=new URL(requested)
  if (target.origin===source.origin || target.protocol!=="https:") return
  return {
    hostname:target.hostname,
    open(){
      if(cancelled()) return window.close()
      opener?.postMessage({openingStory:target.href},source.origin)
      window.opener=null
      location.replace(target.href)
    }
  }
}

export function receive(add:(page:Capture)=>Promise<number>,status:(s:string)=>void){
  const id=new URLSearchParams(location.search).get('receive')
  if(!id) return status('Run Add to Dala from an article tab.')
  window.name='dala'
  let closeTimer:number|undefined
  let holdsQueue=false
  const persisted=()=> (document.getElementById('persist') as HTMLInputElement).checked
  const peers=typeof BroadcastChannel==='function' ? new BroadcastChannel('dala:receive') : undefined

  function acknowledge(count:number,omitted?:number) {
    status(`Added ✓ (${count} in queue)`+(omitted?` · ${omitted} ${omitted===1?'image':'images'} could not be fetched without the extension.`:''))
  }

  // A browser can allocate a second named window when the source crosses sites.
  // Keep a transient queue in the Dala tab that already holds it.
  peers?.addEventListener('message',async ({data})=>{
    if(!holdsQueue || persisted()) return
    if(data?.find===true) peers.postMessage({offer:id,to:data.from})
    if(data?.page && data.to===id){
      try{
        const capture:Capture=data.page
        const count=await add(capture)
        acknowledge(count,capture.missing)
        peers.postMessage({count,missing:capture.missing,to:data.from})
      }catch(error){
        peers.postMessage({error:String(error),to:data.from})
      }
    }
  })

  function forward(capture:Capture):Promise<boolean> {
    if(holdsQueue || !peers || persisted()) return Promise.resolve(false)
    return new Promise((resolve,reject)=>{
      let requested=false
      let timer=window.setTimeout(()=>finish(false),800)
      function finish(success:boolean,error?:string) {
        peers!.removeEventListener('message',reply)
        window.clearTimeout(timer)
        if(error) reject(Error(error))
        else resolve(success)
      }
      function reply({data}:MessageEvent) {
        if(data?.to!==id) return
        if(typeof data.offer==='string' && !requested){
          requested=true
          window.clearTimeout(timer)
          timer=window.setTimeout(()=>finish(false),10000)
          peers!.postMessage({page:capture,from:id,to:data.offer})
        }else if(typeof data.count==='number' && requested){
          acknowledge(data.count,data.missing)
          finish(true)
        }else if(data.error && requested) finish(false,data.error)
      }
      peers.addEventListener('message',reply)
      peers.postMessage({find:true,from:id})
    })
  }

  receiveCapture(id,async (capture,_fromOpener,story)=>{
    clearTimeout(closeTimer)
    const forwarded=await forward(capture)
    if(!forwarded){
      const count=await add(capture)
      holdsQueue=true
      acknowledge(count,capture.missing)
    }
    const follow=forwarded && story
    if(follow) status('Added ✓ · Tap the bookmarklet on '+follow.hostname+' to add the article.')
    if(persisted() || forwarded) closeTimer=window.setTimeout(()=>follow ? follow.open() : window.close(),follow ? 2000 : 1000)
  },status,true)
}
