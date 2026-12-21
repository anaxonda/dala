import { publisherToast } from "./publisher-toast.ts"
import { storyTab } from "./story-tab.ts"
import { collectHn, collectSubstack, collectYouTube } from './capture-sources.ts'
import { prepareMedia } from './media.ts'
import { settlePage } from './capture-settle.ts'
import { captureYouTubeFrames } from './video.ts'
import { pdfDocumentUrl } from './pdf-source.ts'
import type { Capture } from './types.ts'

const script=document.currentScript as HTMLScriptElement | null
if(script?.src){
  const shell=script.dataset.dalaTarget
  const loader=script as HTMLScriptElement & {dalaTab?:Window|null; storyPanel?:HTMLElement|null; dalaToast?:ReturnType<typeof publisherToast>}
  if (!("dalaTab" in loader)) {
    // Older loaders did not reserve the receiver. Try before the first await.
    try { loader.dalaTab=window.open('',shell?'_blank':'dala') } catch { loader.dalaTab=null }
    try { loader.storyPanel=storyTab(loader.dalaTab) } catch { /* Capture the thread regardless. */ }
  }
  const target=new URL(shell || 'index.html',script.src)
  if(/^https?:$/.test(target.protocol)){
    const ui=loader.dalaToast ?? publisherToast(target.href)
    void capture(target,Boolean(shell),ui,loader.dalaTab,loader.storyPanel).catch(()=>ui.failed())
  }
}

async function capture(target:URL,shell:boolean,ui:ReturnType<typeof publisherToast>,receiver?:Window|null,panel?:HTMLElement|null) {
  const id=crypto.getRandomValues(new Uint32Array(4)).join('-')
  if(shell) target.search+=(target.search?'&':'?')+'__dala_receive='+id
  else target.searchParams.set('receive',id)
  const windowName=shell?'_blank':'dala'
  let tab=receiver
  const originalUrl=location.href
  const root=document.documentElement
  const pdfUrl=pdfDocumentUrl(document,originalUrl)
  let page:Capture
  if(pdfUrl){
    page={url:pdfUrl, via:'bookmarklet', pdfUrl:true}
    handoff()
    return
  }
  const videoFrames=await captureYouTubeFrames(document).catch(()=>({}))
  // Discourse recycles rows and updates the address as the reader scrolls.
  const posts=new Map<number,Element>()
  function rememberPosts(){
    for(const row of document.querySelectorAll('.topic-post')){
      const match=row.querySelector('[id^="post_"]')?.id.match(/^post_(\d+)$/) ??
        row.id.match(/^post_(\d+)$/)
      if(match && row.querySelector('.cooked')) posts.set(Number(match[1]),row.cloneNode(true) as Element)
    }
  }
  await settlePage(rememberPosts).catch(()=>{}) // Capture the current DOM if the page cannot be scrolled.
  const clone=root.cloneNode(true) as HTMLElement
  clone.querySelectorAll("[data-dala-open],[data-dala-toast]").forEach(node=>node.remove())
  if(posts.size>clone.querySelectorAll('.topic-post .cooked').length){
    for(const row of clone.querySelectorAll('.topic-post')) row.remove()
    for(const number of [...posts.keys()].sort((a,b)=>a-b)) clone.querySelector('body')?.append(posts.get(number)!)
  }
  const responses:Record<string,string>={}, images:Record<string,string>={...videoFrames}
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
  prepare(clone,document.baseURI,posts.size ? undefined : root)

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

  const source=new URL(originalUrl)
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

  let count=0, total=0
  async function gather(urls:Iterable<string>) {
    const byOrigin=new Map<string,string[]>()
    for(const src of urls){
      total++
      const origin=new URL(src).origin
      const list=byOrigin.get(origin) ?? []
      list.push(src)
      byOrigin.set(origin,list)
    }
    await Promise.all(Array.from(byOrigin.values(),async list=>{
      for(const src of list){
        ui.pictures(++count,total)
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
  // A metadata cover may only be readable on the publisher origin. It is
  // optional, so a failed preview must not add an omission to the queue.
  const cover = clone.querySelector('meta[property="og:image"]')?.getAttribute('content')
  const twitter = clone.querySelector('meta[name="twitter:image"],meta[name="twitter:image:src"]')?.getAttribute('content')
  let preview: string | undefined
  if (cover && twitter === cover && URL.canParse(cover, document.baseURI)) {
    const image = new URL(cover, document.baseURI)
    if (/^https?:$/.test(image.protocol) && !image.username && !image.password &&
        !sources.has(image.href) && !/(?:logo|avatar|favicon|default[-_]?image)/i.test(image.pathname)) {
      preview = image.href
    }
  }
  await gather(preview ? [...sources.keys(),preview] : sources.keys())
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
  page={url:originalUrl,html:clone.outerHTML,responses,images,missing}
  handoff()

  function send(targetTab:Window) {
    const name=shell?'epub-tools':'Dala'
    ui.sending(name)
    let sent=false
    let navigation:number|undefined
    function saveCapture() {
      const link=document.createElement('a')
      link.href='#'
      link.download='page.dala'
      link.textContent='Save page for Dala'
      link.style.cssText='all:initial;position:fixed;top:12px;left:12px;z-index:2147483647;padding:12px 16px;border-radius:8px;background:#116451;color:white;cursor:pointer;font:bold 16px system-ui'
      link.onclick=()=>{
        const blob=new Blob([JSON.stringify(page)],{type:'application/json'})
        const objectUrl=URL.createObjectURL(blob)
        link.href=objectUrl
        setTimeout(()=>link.remove(),0)
        setTimeout(()=>URL.revokeObjectURL(objectUrl),60000)
      }
      root.append(link)
    }
    function done() {
      window.removeEventListener('message',reply)
      clearInterval(probe)
      clearTimeout(navigation)
      clearTimeout(timeout)
    }
    function reply(e:MessageEvent) {
      if(e.source!==targetTab || e.origin!==target.origin) return
      if(e.data?.ready===id && !sent){
        ui.sending(e.data.appName || name)
        sent=true
        clearTimeout(navigation)
        targetTab.postMessage({page,id,openStory:panel?.isConnected && panel.dataset.dalaOpen},target.origin)
      }else if(e.data?.received===id){
        done()
        ui.added(panel===null || e.data.opening,targetTab)
      }else if(e.data?.failed===id){
        done()
        ui.failed()
      }
    }
    function ping() {
      if(targetTab.closed){
        done()
        ui.failed()
        // COOP can sever the window proxy even while the receiver stays open.
        if(!shell) saveCapture()
      }else if(!sent) targetTab.postMessage({probe:id},target.origin)
    }
    const navigate=()=>{targetTab.location.href=target.href}
    window.addEventListener('message',reply)
    const probe=setInterval(ping,200)
    const timeout=setTimeout(()=>{done();ui.show('Timed out',0)},60000)
    try{
      if(targetTab.location.href==='about:blank') return navigate()
    }catch{}
    // Keep a live receiver's transient queue intact. Navigate only if it does not reply.
    ping()
    if(!targetTab.closed) navigation=window.setTimeout(navigate,1000)
  }
  function open(){
    tab=window.open('',windowName)
    if(tab) send(tab)
    return Boolean(tab)
  }
  function handoff(){
    if(tab && !tab.closed) send(tab)
    else {
      ui.blocked()
      const button=document.createElement('button')
      const label=shell?'Add to epub-tools':'Add to Dala'
      button.textContent=label
      button.style.cssText='all:initial;position:fixed;top:12px;left:12px;z-index:2147483647;padding:12px 16px;border-radius:8px;background:#116451;color:white;cursor:pointer;font:bold 16px system-ui'
      button.onclick=()=>{
        if(open()) button.remove()
        else button.textContent='Allow pop-ups · '+label
      }
      root.append(button)
    }
  }
}
