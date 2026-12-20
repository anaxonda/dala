import { collectHn, collectSubstack, collectYouTube } from './capture-sources.ts'
import { prepareMedia } from './media.ts'

const script=document.currentScript as HTMLScriptElement | null
if(script?.src){
  const shell=script.dataset.dalaTarget
  const target=new URL(shell || 'index.html',script.src)
  if(/^https?:$/.test(target.protocol)) void capture(target,Boolean(shell))
}

async function capture(target:URL,shell:boolean) {
  const id=crypto.getRandomValues(new Uint32Array(4)).join('-')
  const root=document.documentElement
  if(shell) target.search+=(target.search?'&':'?')+'__dala_receive='+id
  else target.searchParams.set('receive',id)
  const windowName=shell?'_blank':'dala'
  // Touch browsers may suspend article requests as soon as a new tab takes focus.
  const touch=navigator.maxTouchPoints>0 && matchMedia('(pointer: coarse)').matches
  let tab=touch?null:window.open('',windowName)
  const clone=root.cloneNode(true) as HTMLElement
  const responses:Record<string,string>={}, images:Record<string,string>={}
  const sources=new Map<string,string>()
  function prepare(root:HTMLElement, url:string, liveRoot?:HTMLElement) {
    if(!root.querySelector('.crawler-post, .topic-post .cooked')){
      for(const fallback of root.querySelectorAll('noscript[data-path]')){
        const fragment=fallback.ownerDocument.createElement('template')
        fragment.innerHTML=fallback.innerHTML
        if(fragment.content.querySelector('.crawler-post .post[itemprop="text"]')) fallback.replaceWith(fragment.content)
      }
    }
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
  await Promise.allSettled([
    collectSubstack(source,responses,load),
    collectYouTube(source,responses,load),
    collectHn(source,responses,load),
  ])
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
    tab=window.open('',windowName)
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
