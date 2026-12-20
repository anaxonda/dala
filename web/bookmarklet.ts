import type { Capture } from './types.ts'

// Serialized into the bookmark. Keep this function self-contained.
async function capture(site:string) {
  const root=document.documentElement
  if(root.dataset.dala==='1'){
    window.postMessage({type:'dala:add',id:Date.now()},location.origin)
    return
  }
  const target=new URL(site)
  const id=crypto.getRandomValues(new Uint32Array(4)).join('-')
  target.searchParams.set('receive',id)
  const tab=window.open('','dala')
  if(!tab) return alert('Allow pop-ups to add pages to Dala.')
  const clone=root.cloneNode(true) as HTMLElement
  clone.querySelectorAll('input,textarea,script:not([type="application/ld+json"]),style,iframe,noscript').forEach(e=>e.remove())
  const responses:Record<string,string>={}, images:Record<string,string>={}
  let missing=0
  const page={url:location.href,html:clone.outerHTML,responses,images}
  async function load(url:string) {
    const r=await fetch(url,{signal:AbortSignal.timeout(12000)})
    if(!r.ok) throw Error()
    return r
  }
  const next=document.querySelector<HTMLAnchorElement>('a.pageNav-jump--next, a[rel=next], .morelink')
  let extra=next?.href
  if(/(^|\.)reddit\.com$/.test(location.hostname)) extra=location.origin+location.pathname.replace(/\/$/,'')+'.json?raw_json=1'
  for(let n=0;extra && n<10 && new URL(extra).origin===location.origin && !responses[extra];n++){
    try{
      const text=responses[extra]=await (await load(extra)).text()
      const href=new DOMParser().parseFromString(text,'text/html').querySelector('a.pageNav-jump--next, .morelink')?.getAttribute('href')
      extra=href?new URL(href,extra).href:undefined
    }catch{break}
  }
  for(const img of Array.from(document.images)){
    try{
      const src=new URL(img.dataset.src||img.dataset.lazySrc||img.currentSrc||img.src,location.href).href
      if(images[src] || !/^https?:/.test(src) || src===location.href) continue
      const blob=await (await load(src)).blob()
      if(!blob.type.startsWith('image/')) throw Error()
      images[src]=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(String(reader.result))
        reader.onerror=reject
        reader.readAsDataURL(blob)
      })
      if(img.src) images[img.src]=images[src]
    }catch{missing++}
  }
  function ready(e:MessageEvent){
    if(e.source!==tab || e.origin!==target.origin || e.data?.ready!==id) return
    window.removeEventListener('message',ready)
    tab!.postMessage({page,id,missing},target.origin)
  }
  window.addEventListener('message',ready)
  setTimeout(()=>window.removeEventListener('message',ready),60000)
  tab.location.href=target.href
}

export function bookmarklet(site:string){
  return 'javascript:void ('+capture.toString()+')('+JSON.stringify(site)+')'
}

export function receive(add:(page:Capture)=>Promise<number>,status:(s:string)=>void){
  const id=new URLSearchParams(location.search).get('receive')
  if(!opener || !id) return status('Run Add to Dala from an article tab.')
  async function incoming(e:MessageEvent){
    if(e.source!==opener || e.data?.id!==id) return
    removeEventListener('message',incoming)
    try{
      const {page,missing}=e.data
      if(!/^https?:\/\//.test(e.origin) || new URL(page.url).origin!==e.origin || typeof page.html!=='string') throw Error('Invalid page capture.')
      const count=await add({url:page.url,html:page.html,images:page.images,responses:page.responses})
      status(`Added ✓ (${count} in queue)`+(missing?` · ${missing} images could not be fetched without the extension.`:''))
      if((document.getElementById('persist') as HTMLInputElement).checked) setTimeout(()=>window.close(),missing?3000:1000)
    } catch(e){status(String(e))}
  }
  addEventListener('message',incoming)
  opener.postMessage({ready:id},'*')
}
