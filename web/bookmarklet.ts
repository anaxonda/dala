import { prepareMedia } from './media.ts'
import type { Capture } from './types.ts'

// Serialized into the bookmark with prepareMedia. Keep external references in its arguments.
async function capture(site:string, prepareMedia: (root:ParentNode, url:string, liveRoot?:ParentNode)=>void) {
  const root=document.documentElement
  const id=crypto.getRandomValues(new Uint32Array(4)).join('-')
  if(root.dataset.dala==='1'){
    const timer=setTimeout(()=>{
      window.removeEventListener('message',added)
      alert('Dala did not respond. Reload the article and try again.')
    },10000)
    function added(e:MessageEvent) {
      if(e.source!==window || e.origin!==location.origin || e.data?.type!=='dala:added' || e.data.id!==id) return
      clearTimeout(timer)
      window.removeEventListener('message',added)
      if(!e.data.ok) alert('Dala could not add this page. Try again from the extension toolbar.')
    }
    window.addEventListener('message',added)
    window.postMessage({type:'dala:add',id},location.origin)
    return
  }
  const target=new URL(site)
  target.searchParams.set('receive',id)
  // Touch browsers may suspend article requests as soon as a new tab takes focus.
  const touch=navigator.maxTouchPoints>0 && matchMedia('(pointer: coarse)').matches
  let tab=touch?null:window.open('','dala')
  const clone=root.cloneNode(true) as HTMLElement
  const responses:Record<string,string>={}, images:Record<string,string>={}
  const sources=new Map<string,string>()
  function prepare(root:HTMLElement, url:string, liveRoot?:HTMLElement) {
    prepareMedia(root,url,liveRoot)
    root.querySelectorAll('input,textarea,script:not([type="application/ld+json"]),style,iframe,noscript').forEach(e=>e.remove())
    for(const img of root.querySelectorAll<HTMLImageElement>('img[src]')){
      if(/^https?:/i.test(img.src)){
        const fallback=img.getAttribute('data-dala-image-fallback')
        if(fallback && /^https?:/i.test(fallback)) sources.set(img.src,fallback)
        else if(!sources.has(img.src)) sources.set(img.src,'')
      }
    }
  }
  prepare(clone,document.baseURI,root)

  async function load(url:string) {
    const r=await fetch(url,{signal:AbortSignal.timeout(12000)})
    if(!r.ok) throw Error()
    return r
  }
  function next(doc:Document, url:string) {
    const selector='[rel~="next"][href], a.pageNav-jump--next[href], a.pageNavSimple-el--next[href], a.morelink[href]'
    for(const link of doc.querySelectorAll(selector)){
      try{
        const candidate=new URL(link.getAttribute('href')!,url)
        candidate.hash=''
        if(candidate.origin===location.origin && candidate.href!==url) return candidate.href
      }catch{}
    }
  }

  const source=new URL(location.href)
  source.hash=''
  if(/(^|\.)reddit\.com$/.test(source.hostname) && /^\/(?:r\/[^/]+\/)?(?:comments|gallery)\//.test(source.pathname)){
    const api=new URL(source)
    api.pathname=api.pathname.replace(/^\/gallery\//,'/comments/').replace(/\/$/,'')+'.json'
    api.searchParams.set('raw_json','1')
    try{responses[api.href]=await (await load(api.href)).text()}catch{}
  }
  let extra=next(document,document.baseURI)
  for(let n=0;extra && n<10 && extra!==source.href && !Object.hasOwn(responses,extra);n++){
    try{
      const doc=new DOMParser().parseFromString(await (await load(extra)).text(),'text/html')
      prepare(doc.documentElement,extra)
      responses[extra]=doc.documentElement.outerHTML
      extra=next(doc,extra)
    }catch{break}
  }

  async function gather(urls:Iterable<string>) {
    const byOrigin=new Map<string,string[]>()
    for(const src of urls){
      const origin=new URL(src).origin
      const list=byOrigin.get(origin) ?? []
      list.push(src)
      byOrigin.set(origin,list)
    }
    await Promise.all(Array.from(byOrigin.values(),async list=>{
      for(const src of list){
        try{
          const blob=await (await load(src)).blob()
          if(!blob.type.startsWith('image/')) throw Error()
          images[src]=await new Promise<string>((resolve,reject)=>{
            const reader=new FileReader()
            reader.onload=()=>resolve(String(reader.result))
            reader.onerror=reject
            reader.readAsDataURL(blob)
          })
        }catch{/* An unavailable image can still have a lower-resolution source. */}
      }
    }))
  }
  await gather(sources.keys())
  const alternates=new Set<string>()
  for(const [src,fallback] of sources){
    if(!images[src] && fallback && !sources.has(fallback)) alternates.add(fallback)
  }
  await gather(alternates)
  let missing=0
  for(const [src,fallback] of sources){
    if(!images[src] && images[fallback]) images[src]=images[fallback]
    if(!images[src]) missing++
  }
  const page={url:location.href,html:clone.outerHTML,responses,images,missing}

  function send(targetTab:Window) {
    let sent=false
    let navigation:number|undefined
    function done() {
      window.removeEventListener('message',reply)
      clearInterval(probe)
      clearTimeout(navigation)
      clearTimeout(timeout)
    }
    function reply(e:MessageEvent) {
      if(e.source!==targetTab || e.origin!==target.origin) return
      if(e.data?.ready===id && !sent){
        sent=true
        clearInterval(probe)
        clearTimeout(navigation)
        targetTab.postMessage({page,id},target.origin)
      }else if(e.data?.received===id) done()
    }
    const ping=()=>targetTab.postMessage({probe:id},target.origin)
    const navigate=()=>{targetTab.location.href=target.href}
    window.addEventListener('message',reply)
    const probe=setInterval(ping,200)
    const timeout=setTimeout(done,60000)
    try{
      if(targetTab.location.href==='about:blank') return navigate()
    }catch{}
    // Keep a live receiver's transient queue intact. Navigate only if it does not reply.
    ping()
    navigation=window.setTimeout(navigate,1000)
  }
  function open(){
    tab=window.open('','dala')
    if(tab) send(tab)
    return Boolean(tab)
  }
  if(tab && !tab.closed) send(tab)
  else if(navigator.userActivation?.isActive && open()) return
  else {
    const button=document.createElement('button')
    button.textContent='Open Dala to add this page'
    button.style.cssText='all:initial;position:fixed;top:12px;left:12px;z-index:2147483647;padding:12px 16px;border-radius:8px;background:#116451;color:white;cursor:pointer;font:bold 16px system-ui'
    button.onclick=()=>{
      if(open()) button.remove()
      else button.textContent='Allow pop-ups and tap to open Dala'
    }
    root.append(button)
  }
}

export function bookmarklet(site:string){
  const script='void ('+capture.toString()+')('+JSON.stringify(site)+','+prepareMedia.toString()+')'
  // Keep the bookmark compact while protecting URL delimiters and stripped whitespace.
  return 'javascript:'+script.replace(/[?#%\t\r\n]/g,encodeURIComponent)
}

export function receive(add:(page:Capture)=>Promise<number>,status:(s:string)=>void){
  const id=new URLSearchParams(location.search).get('receive')
  if(!id) return status('Run Add to Dala from an article tab.')
  window.name='dala'
  let initialized=false
  let closeTimer:number|undefined
  let pending: {id:string; source:MessageEventSource; origin:string}|undefined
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

  async function incoming(e:MessageEvent){
    if(!e.source || !/^https?:\/\//.test(e.origin)) return
    const source=e.source as Window
    if(typeof e.data?.probe==='string'){
      if(!initialized && e.data.probe!==id) return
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
    clearTimeout(closeTimer)
    try{
      const {page}=e.data
      if(new URL(page.url).origin!==e.origin || typeof page.html!=='string') throw Error('Invalid page capture.')
      const missing=page.missing ?? e.data.missing // Existing bookmarks send this outside the page.
      const capture:Capture={url:page.url,html:page.html,images:page.images,responses:page.responses,
        missing:Number.isSafeInteger(missing) && missing>0 ? missing : 0}
      const forwarded=await forward(capture)
      if(!forwarded){
        const count=await add(capture)
        holdsQueue=true
        acknowledge(count,capture.missing)
      }
      source.postMessage({received:e.data.id},e.origin)
      if(persisted() || forwarded) closeTimer=window.setTimeout(()=>window.close(),1000)
    } catch(e){status(String(e))}
  }
  addEventListener('message',incoming)
  opener?.postMessage({ready:id},'*')
}
