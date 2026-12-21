import { publisherToast } from "./publisher-toast.ts"
import { verificationAdvice, verificationPending } from "./verification.ts"
import { storyTarget } from "./linked.ts"
import { storyTab } from "./story-tab.ts"
import { pdfDocumentUrl } from "./pdf-source.ts"
import type { Capture } from './types.ts'

// This function is serialized as the installed bookmark. Keep its handoff
// compatible with future capture.js releases and the existing extension bridge.
function loadCapture(toast:typeof publisherToast, offer:typeof storyTab, pending:typeof verificationPending, pdf:typeof pdfDocumentUrl, advice:string, site:string, asset?:string) {
  const ui=toast(site)
  if(pending()){
    document.querySelector('[data-dala-toast]')?.setAttribute('data-dala-check',advice)
    return ui.show(advice,0)
  }
  const name=asset?'epub-tools':'Dala'
  const root=document.documentElement
  const id=crypto.getRandomValues(new Uint32Array(3)).join('-')
  function listen(tab:Window, origin:string, handler:(data:any)=>void) {
    const timer=setTimeout(()=>{removeEventListener('message',reply);ui.show('Timed out',0)},tab===window?10000:60000)
    function reply(e:MessageEvent){
      if(e.source===tab && e.origin===origin && (e.data?.ready===id || e.data?.received===id || e.data?.failed===id || e.data?.id===id && e.data.type==='dala:added')){
        if(e.data.ready===id){
          return handler(e.data)
        }
        clearTimeout(timer)
        removeEventListener('message',reply)
        if(e.data.failed || e.data.ok===false) ui.failed()
        else ui.added(tab!==window && (script.storyPanel===null || e.data.opening),tab===window?null:tab)
      }
    }
    addEventListener('message',reply)
  }
  if(!asset && root.dataset.dala==='1'){
    ui.sending(name)
    listen(window,location.origin,()=>{})
    return postMessage({type:'dala:add',id},location.origin)
  }
  const script=document.createElement('script') as HTMLScriptElement & {dalaTab?:Window|null; storyPanel?:HTMLElement|null; dalaToast?:ReturnType<typeof publisherToast>}
  script.dalaToast=ui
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
      let sent=false
      listen(tab,target,async data=>{
        if(sent) return
        sent=true
        try {
          clearInterval(ping)
          const pdfUrl=pdf(document,location.href)
          if(pdfUrl){
            ui.sending(data.appName || name)
            tab.postMessage({id,page:{url:pdfUrl,via:'bookmarklet',pdfUrl:true}},target)
            return
          }
          if(location.hostname.endsWith('.wikipedia.org') && root.querySelector('.geo-inline')){
            for(let i=0;i<20 && !root.querySelector('.wmamapbutton');i++) await new Promise(r=>setTimeout(r,150))
          }
          const clone=root.cloneNode(true) as Element
          clone.querySelectorAll('input,textarea,script,iframe,[data-dala-open],[data-dala-toast]').forEach(node=>node.remove())
          // When external scripts are blocked the receiver cannot refetch even
          // public same-origin pictures unless the publisher also allows CORS.
          const images:Record<string,string>={}
          const signal=AbortSignal.timeout(5000)
          let left=12e6
          const urls=[...new Set(Array.from(clone.querySelectorAll<HTMLImageElement>('article img,main img'),i=>i.src).filter(s=>s.startsWith(location.origin+'/')))].slice(0,24)
          for(const [i,src] of urls.entries()){
            if(signal.aborted) break
            ui.pictures(i+1,urls.length)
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
          ui.sending(data.appName || name)
          const panel=script.storyPanel
          tab.postMessage({id,openStory:panel?.isConnected && panel.dataset.dalaOpen,page:{url:location.href,html:clone.outerHTML,images}},target)
        }catch{ui.failed()}
      })
      tab.location.replace(receiver.href)
      return true
    }
    if(send()) return
    ui.blocked()
    const button=document.createElement('button')
    button.textContent='Add to '+name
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
  const script='void ('+loadCapture.toString()+')('+publisherToast.toString()+','+storyTab.toString()+','+verificationPending.toString()+','+pdfDocumentUrl.toString()+','+[verificationAdvice,...args].map(arg=>JSON.stringify(arg)).join(',')+')'
  // Keep the bookmark compact while protecting URL delimiters and stripped whitespace.
  return 'javascript:'+script.replace(/[?#%\t\r\n]/g,encodeURIComponent)
}

export function receiveCapture(
  id:string,
  add:(page:Capture,fromOpener:boolean,story?:ReturnType<typeof forwardedStory>)=>void|Promise<void>,
  status:(message:string)=>void,
  reusable=false,
  appName="Dala",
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
      source.postMessage({ready:pending.id,appName},e.origin)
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
      source.postMessage({received:e.data.id,opening:story?.opening},e.origin)
    } catch(error){
      source.postMessage({failed:e.data.id},e.origin)
      status(String(error))
    }
  }
  addEventListener('message',incoming)
  if (opener) opener.postMessage({ready:id,appName},'*')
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
    opening:false,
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
    if(follow) follow.opening=true
    if(follow) status('Added ✓ · Tap the bookmarklet on '+follow.hostname+' to add the article.')
    if(persisted() || forwarded) closeTimer=window.setTimeout(()=>follow ? follow.open() : window.close(),follow ? 2000 : 1000)
  },status,true)
}
