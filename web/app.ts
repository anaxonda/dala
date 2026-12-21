import {verificationAdvice} from "./verification.ts"
import { linkedQueue, storyTarget } from "./linked.ts"
import { isSetupPage, setupAdvice } from "./setup-page.ts"
import type { ExtensionJob } from './extension-options.ts'
import JSZip from 'jszip'
import { extract } from './extract.ts'
import { makeBook } from './epub.ts'
import { bookReaderHtml } from './reader.ts'
import { records, updateQueue, type Book } from './store.ts'
import { bookmarklet, receive } from './bookmarklet.ts'
import { discoverFeedLinks, extractWithContent } from './content.ts'
import { printBook } from './output.ts'
import { optionsForm } from './options.ts'
import { summarize, translate } from './translate.ts'
import { relay } from "./relay.ts"
import type { Capture, Article } from './types.ts'

const $ = (id:string)=>document.getElementById(id) as HTMLInputElement
const status = (s:string)=>{ $('status').textContent=s }
const params = new URLSearchParams(location.search)
const extension = /^(moz|chrome)-extension:$/.test(location.protocol)
const form=optionsForm(extension,status)
const publicSite = location.origin === 'https://anaxonda.github.io' && /^\/dala(?:\/|$)/.test(location.pathname)
const archiveDates = new Set<string>()
const publicFetcher = publicSite ? import('./relay-config.js').then(({relayConfig}) => {
  if (!relayConfig.url || !relayConfig.turnstileSiteKey) return
  return relay({...relayConfig, onSource: ({timestamp}) => {
    const date = timestamp.slice(0,4)+'-'+timestamp.slice(4,6)+'-'+timestamp.slice(6,8)+' '+timestamp.slice(8,10)+':'+timestamp.slice(10,12)+' UTC'
    archiveDates.add(date)
    $('relay-source').textContent = 'Wayback Machine snapshot · '+[...archiveDates].join(', ')
    $('relay-source').hidden = false
  }, onError: error => {
    if (error.code === 'relay-unavailable') return
    $('relay-error').textContent = error.message
    $('relay-error').hidden = false
  }})
}).catch(() => undefined) : Promise.resolve(undefined)
const network = async (url:string)=>{
  checkJob()
  if (!/^https?:\/\//i.test(url)) throw Error('Only web links are supported.')
  const timeout=AbortSignal.timeout(20000)
  const signal=controller?AbortSignal.any([controller.signal,timeout]):timeout
  const fallback=await publicFetcher
  const response=fallback ? await fallback(url,{signal:controller?.signal}) :
    await fetch(url,{credentials:extension && $('includeCookies').checked?'include':'omit',signal,referrerPolicy:'no-referrer'})
  if(extension && $('openBlocked').checked && [401,403].includes(response.status) &&
     (queue.some(page=>page.url===url) || $('links').value.split(/\s+/).includes(url))){
    const api=(globalThis as any).browser ?? (globalThis as any).chrome
    await api.tabs.create({url,active:false})
  }
  return response
}
type Queued = Capture & { added?:number, article?:Article, missingLinkedArticle?:string }
let queue:Queued[] = [], books:Book[] = []
const selected = new Set<string>()
let editing: Set<string> | undefined
let persistent = true
const channel = typeof BroadcastChannel==='function' ? new BroadcastChannel('dala') : undefined

function download(bytes:ArrayBuffer,name:string) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([bytes],{type:name.endsWith('.epub')?'application/epub+zip':'application/zip'}))
  link.download=name.replace(/[\\/:*?"<>|]/g,'_')
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
function action(label:string, fn:()=>Promise<void>) {
  const b=document.createElement('button')
  b.textContent=label
  b.className='secondary'
  b.onclick=()=>fn().catch(report)
  return b
}
function report(e:unknown) {
  status(e instanceof Error?e.message:String(e))
}
function omission(count:number) {
  return count===1 ? '1 image left out' : count+' images left out'
}
function needsCapture(page:Queued) {
  return !page.html && !page.article
}
function renderSelection() {
  const count=queue.filter(page=>selected.has(page.url)).length
  $('select-all').checked=count>0 && count===queue.length
  $('select-all').indeterminate=count>0 && count<queue.length
  $('delete-selected').disabled=count===0
}
function render() {
  const links=linkedQueue(queue)
  const currentUrls=new Set(queue.map(page=>page.url))
  for(const url of selected) if(!currentUrls.has(url)) selected.delete(url)
  $('queue').replaceChildren(...queue.map(page=>{
    const row=document.createElement('li')
    const link=document.createElement('a')
    link.href=page.url
    link.target='_blank'
    link.rel='noopener noreferrer'
    link.textContent=page.url
    const state=document.createElement('span')
    state.className='queue-state'
    state.textContent=needsCapture(page)?'Open to add':'Ready'
    const source=document.createElement('div')
    source.className='queue-source'
    source.append(state,link)
    const select=document.createElement('input')
    select.type='checkbox'
    select.checked=selected.has(page.url)
    select.setAttribute('aria-label','Select '+page.url)
    select.onchange=()=>{
      if(select.checked) selected.add(page.url)
      else selected.delete(page.url)
      renderSelection()
    }
    const remove=action('Remove',()=>editQueue(()=>removeQueued([page.url])))
    remove.setAttribute('aria-label','Remove '+page.url+' from the queue')
    row.append(select,source,remove)
    if(page.images && !page.responses && !Object.keys(page.images).length){
      const note=document.createElement('small')
      note.textContent='Only this page was captured. For more images or thread pages, use the extension.'
      row.append(note)
    }
    if(page.missing && page.missing>0){
      const warning=document.createElement('small')
      warning.textContent=omission(page.missing)+(extension?'. Try reloading the article.':'. Try adding this page with the extension.')
      row.append(warning)
    }
    const missingUrl=page.missingLinkedArticle ?? page.article?.missingLinkedArticle ??
      (!page.article && !extension ? storyTarget(page) : undefined)
    if(missingUrl && /^https?:\/\//i.test(missingUrl)){
      const warning=document.createElement('small')
      if(links.find(missingUrl)){
        warning.textContent='Article ✓'
        row.append(warning)
        return row
      }
      const articleLink=document.createElement('a')
      articleLink.href=missingUrl
      articleLink.target='_blank'
      articleLink.rel='noopener noreferrer'
      articleLink.textContent='Open article'
      warning.append('The article is on '+new URL(missingUrl).hostname+'. 1. Tap ',articleLink)
      if (!extension) warning.append(' 2. Tap the bookmarklet there.')
      else warning.append(' 2. Add it with the extension.')
      row.append(warning)
    }
    return row
  }))
  $('queue-tools').hidden=!queue.length
  renderSelection()
  const needsChecklist=queue.some(needsCapture)
  $('checklist-help').hidden=!needsChecklist
  if(needsChecklist) $('queue').setAttribute('aria-describedby','checklist-help')
  else $('queue').removeAttribute('aria-describedby')
  $('books').replaceChildren(...books.map(book=>{
    const row=document.createElement('li')
    const title=document.createElement('span')
    title.textContent=book.title
    row.append(title,action('Read',async()=>{
      reader.srcdoc=await bookReaderHtml(book,extension)
      reading=book
      dialog.showModal()
    }),action('Save EPUB',async()=>download(book.bytes,book.title+'.epub')),action('Remove',async()=>{
      await records('books',book.id).catch(e=>{ if(persistent) throw e })
      books=books.filter(b=>b!==book)
      render()
    }))
    return row
  }))
}
async function add(page:Queued) {
  if (!/^https?:\/\//i.test(page.url)) throw Error('Use an HTTP or HTTPS page.')
  const i=queue.findIndex(p=>p.url===page.url)
  if(i>=0 && !page.html && !page.article && (queue[i].html || queue[i].article)) return queue.length
  if(!extension && page.html && page.images){
    // Sidebars and tracking pixels can fail to load without affecting the book.
    // Count only images in the article that the writer will receive.
    const article=await extract(page)
    page.missingLinkedArticle=article.missingLinkedArticle
    const body=new DOMParser().parseFromString(article.html,'text/html')
    const images=page.images
    page.missing=Array.from(body.images).filter(img=>{
      const sources=[img.getAttribute('src'),img.getAttribute('data-dala-image-fallback')]
      return !sources.some(src=>src && (src.startsWith('data:') || Object.hasOwn(images,src)))
    }).length
  }
  page.added=queue[i]?.added ?? Date.now()
  if(persistent) await records('queue',page)
  if(i>=0) queue[i]=page
  else queue.push(page)
  channel?.postMessage('queue')
  render()
  return queue.length
}
async function save(title:string,bytes:ArrayBuffer) {
  const book={title,bytes,id:crypto.randomUUID()}
  if(persistent) await records('books',book)
  books.unshift(book)
  render()
}
function readLinks(field:HTMLInputElement) {
  return new Set(field.value.trim().split(/\s+/).filter(Boolean).map(raw=>{
    try {
      const url=new URL(raw)
      if(['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url.href
    } catch { /* Report the invalid entry below. */ }
    field.setAttribute('aria-invalid','true')
    field.focus()
    throw Error('Enter a full HTTP or HTTPS link for '+raw+'.')
  }))
}

async function prepareLink(href:string):Promise<Queued> {
  const url=new URL(href)
  if(isSetupPage(url)) throw Error(setupAdvice)
  const page:Queued={url:href,via:'paste'}
  if(extension || (url.hostname==='news.ycombinator.com' && /^\/item\/?$/.test(url.pathname))){
    try {
      page.article=await extract(page,async target=>{
        const response=await network(target)
        if(response.ok && new URL(target).hostname==='hn.algolia.com'){
          page.responses={[target]:await response.clone().text()}
        }
        return response
      })
    }
    catch { /* Keep a checklist entry so the user can add the rendered page. */ }
  } else if (/^[\w-]+\.wikipedia\.org$/.test(url.hostname) && url.pathname.startsWith('/wiki/')){
    try {
      const res=await network(url.origin+'/api/rest_v1/page/html/'+url.pathname.slice(6))
      if(res.ok) page.html=await res.text()
    } catch { /* A failed fetch still belongs in the checklist. */ }
  }
  // Some publishers allow direct, signed-out reading from other sites.
  // Never use an opaque response or treat an HTTP error page as an article.
  if (!extension && needsCapture(page) && (url.protocol === 'https:' || await publicFetcher) && url.hostname !== 'news.ycombinator.com') {
    try {
      const response = await network(href)
      if (response.ok && /^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') ?? '')) {
        page.html = await response.text()
        page.finalUrl = response.url || href
      }
    } catch { checkJob() }
  }
  return page
}

async function addLinks(download=false){
  const raw=readLinks($('links'))
  if(!raw.size) return
  const urls=await discoverFeedLinks([...raw],form.read(),network)
  if(!urls.length) throw Error('No posts were found in that date range.')
  for(const [index,href] of urls.entries()){
    advance(index,urls.length)
    status('Adding '+(index+1)+' of '+urls.length+' · '+href)
    $('finish').hidden=!download || !queue.some(page=>!needsCapture(page))
    if(queue.some(page=>page.url===href && !needsCapture(page))) continue
    const page=await prepareLink(href)
    if(finishing){
      controller=new AbortController()
      return
    }
    checkJob()
    await add(page)
  }
  $('links').value=''
  if(urls.length) status(queue.some(needsCapture)?'Some links need to be opened first.':'Pages added.')
}

async function changeQueue(remove:string[], put:Queued[] = []) {
  await updateQueue(remove,persistent?put:[]).catch(error=>{ if(persistent) throw error })
  const removed=new Set(remove)
  const retained=queue.filter(page=>!removed.has(page.url))
  const retainedUrls=new Set(retained.map(page=>page.url))
  queue=[...retained,...put.filter(page=>!retainedUrls.has(page.url))]
  channel?.postMessage('queue')
  render()
}

async function removeQueued(urls:string[]) {
  await changeQueue(urls)
  status(queue.length ? 'Pages removed.' : 'Queue cleared.')
  if(!queue.length) $('links').focus()
}

function editQueue(run:()=>Promise<void>) {
  if(!$('add').disabled) return queueAction(run)
  return Promise.resolve()
}

function showQueueEditor(open:boolean) {
  editing=open?new Set(queue.map(page=>page.url)):undefined
  $('edit-links').hidden=!open
  $('edit-links-button').setAttribute('aria-expanded',String(open))
  if(editing){
    $('queue-urls').removeAttribute('aria-invalid')
    $('queue-urls').value=[...editing].join('\n')
    $('queue-urls').focus()
  }else if(queue.length) $('edit-links-button').focus()
  else $('links').focus()
}

$('select-all').onchange=()=>{
  selected.clear()
  if($('select-all').checked) for(const page of queue) selected.add(page.url)
  for(const checkbox of document.querySelectorAll<HTMLInputElement>('#queue input[type="checkbox"]')){
    checkbox.checked=$('select-all').checked
  }
  renderSelection()
}
$('delete-selected').onclick=()=>editQueue(()=>removeQueued([...selected]))
$('clear-queue').onclick=()=>editQueue(()=>removeQueued(queue.map(page=>page.url)))
$('edit-links-button').onclick=()=>showQueueEditor(!editing)
$('cancel-links').onclick=()=>showQueueEditor(false)
$('queue-urls').oninput=()=>$('queue-urls').removeAttribute('aria-invalid')
$('save-links').onclick=()=>editQueue(async()=>{
  if(!editing) return
  const urls=readLinks($('queue-urls'))
  const remove=[...editing].filter(url=>!urls.has(url))
  const put:Queued[]=[]
  for(const url of urls){
    if(!queue.some(page=>page.url===url)){
      const page=await prepareLink(url)
      page.added=Date.now()
      put.push(page)
    }
  }
  await changeQueue(remove,put.filter(page=>!queue.some(existing=>existing.url===page.url)))
  showQueueEditor(false)
  status('Queue updated.')
})

let controller:AbortController|undefined
let finishing=false
let retryPages:Queued[]=[]
let originalPages:Queued[]=[]
const progress=document.getElementById('progress') as HTMLProgressElement

function advance(done:number,total:number){
  progress.max=Math.max(total,1)
  progress.value=done
}
function checkJob(){
  controller?.signal.throwIfAborted()
}
$('cancel').onclick=()=>controller?.abort()
$('finish').onclick=()=>{
  finishing=true
  controller?.abort()
  $('finish').hidden=true
}
$('retry').onclick=()=>queueAction(async()=>{
  const pages=[]
  for(const page of retryPages){
    const saved=queue.find(row=>row.url===page.url)
    const ready=saved && !needsCapture(saved)?saved:await prepareLink(page.url)
    checkJob()
    await add(ready)
    pages.push(ready)
  }
  await convert(pages)
})
$('original').onclick=()=>queueAction(()=>convert(originalPages,true))

async function queueAction(run:()=>Promise<void>) {
  if(controller) return
  controller=new AbortController()
  finishing=false
  archiveDates.clear()
  $('relay-source').hidden=$('relay-error').hidden=true
  $('add').disabled=$('download').disabled=$('links').readOnly=true
  $('queue').setAttribute('aria-busy','true')
  $('cancel').hidden=progress.hidden=false
  $('retry').hidden=$('original').hidden=true
  progress.removeAttribute('value')
  try {
    await run()
  } catch (error) {
    if(controller.signal.aborted) status('Cancelled. Your queue is unchanged except for pages already added.')
    else report(error)
  } finally {
    controller=undefined
    $('queue').removeAttribute('aria-busy')
    $('add').disabled=$('download').disabled=$('links').readOnly=false
    $('cancel').hidden=$('finish').hidden=progress.hidden=true
  }
}

async function convert(pages:Queued[],original=false) {
  const options=form.read()
  if(!pages.length) throw Error('Paste a link or add a page from your bookmarks.')
  retryPages=[]
  const unavailable=pages.filter(page=>!extension && needsCapture(page) && !options.archive)
  if(unavailable.length && !finishing){
    retryPages=unavailable
    $('retry').hidden=false
    throw Error('Add the marked pages or remove them before downloading.')
  }
  const chapters:{article:Article,page:Queued}[]=[]
  const translateBook=!original && !!options.translation.provider
  const customize=options.noComments || options.commentsOnly || options.hnComments || options.archive || options.thumbnails || options.forum
  const links=linkedQueue(pages)
  for(const [i,page] of links.work.entries()){
    if(links.used.has(page)) continue
    let linked:Capture|undefined
    advance(i,pages.length+1)
    $('finish').hidden=finishing || !chapters.length
    status('Preparing '+(i+1)+' of '+pages.length+' · '+page.url)
    try {
      // HN's CSP can leave the bookmarklet with only the displayed thread.
      // Its public API can still provide structured replies from the site.
      const hn=new URL(page.url).hostname==='news.ycombinator.com'
      const target=page.article?.linkedArticle?.url
      const reuse=page.article && !customize && !(target && links.find(target))
      const source=reuse?page.article!:
        await extractWithContent(page,{...options,findLinked:links.find,onLinked:item=>{linked=item}},extension || customize || hn || !page.html || (page.via==='paste' && await publicFetcher)?network:undefined)
      checkJob()
      let article=source
      if(!original && (options.summary || translateBook)){
        try {
          if(options.summary) article=await summarize(article,options.translation,controller?.signal)
          if(translateBook) article=await translate(article,options.translation,controller?.signal)
        } catch(error) {
          checkJob()
          originalPages=pages
          $('original').hidden=false
          throw error
        }
      }
      checkJob()
      chapters.push({article,page:links.attach(page,linked)})
    } catch(error) {
      if(finishing && controller?.signal.aborted){
        controller=new AbortController()
        retryPages.push(...links.work.slice(i).filter(item=>!links.used.has(item)))
        break
      }
      checkJob()
      if(!$('original').hidden) throw error
      retryPages.push(page)
      $('retry').hidden=false
      if(pages.length===1) throw error
    }
  }
  chapters.sort(links.compare)
  $('finish').hidden=true
  $('retry').hidden=!retryPages.length
  if(!chapters.length) throw Error('No pages could be saved. Open them and use Add to Dala, then retry.')
  const title=$('title').value.trim() || (chapters.length===1?chapters[0].article.title:'Dala reading list')
  status('Making your book…')
  advance(pages.length,pages.length+1)
  const lang=translateBook && options.translation.display==='replace'?options.translation.language:undefined
  // Where CSP prevented collection, fetch public illustrations at export.
  // Never retry a throttled image host for the rest of this book.
  const limited=new Set<string>()
  const images=async(url:string)=>{
    const {hostname,protocol}=new URL(url)
    if(limited.has(hostname)) throw Error('Image host asked us to wait.')
    if(!extension && protocol!=='https:' && !await publicFetcher){
      throw Error('Image unavailable in this capture.')
    }
    const response=await network(url)
    if(response.status===429) limited.add(hostname)
    return response
  }
  const {bytes,missing,missingByChapter}=await makeBook(title,chapters,images,lang,options)
  checkJob()
  const pdf=options.outputFormat==='pdf'
  if(pdf) await printBook(bytes,options.pdfPageSize)
  else download(bytes,title+'.epub')
  advance(1,1)
  for(const [index,{page,article}] of chapters.entries()){
    const row=queue.find(q=>q.url===page.url && q.added===page.added)
    const count=missingByChapter[index]
    if(!row || ((row.missing??0)===count && row.missingLinkedArticle===article.missingLinkedArticle)) continue
    row.missing=count
    row.missingLinkedArticle=article.missingLinkedArticle
    if(persistent) await records('queue',row)
  }
  if(persistent) channel?.postMessage('queue')
  await save(title,bytes)
  status((pdf?'Choose Save as PDF in the print dialog.':'EPUB ready.')+(missing?' '+omission(missing)+'.':'')+
    (retryPages.length?' Skipped '+retryPages.length+' pages. Retry to make a separate book.':''))
}

async function openFile(file:File) {
  if(/\.dala$/i.test(file.name)){
    const invalid=()=>Error('This .dala file is invalid. Save the page again from the article tab.')
    const record=(value:unknown):value is Record<string,unknown>=>
      value!==null && typeof value==='object' && !Array.isArray(value)
    function isWebUrl(value:unknown):value is string {
      if(typeof value!=='string') return false
      try {
        const url=new URL(value)
        return /^https?:$/.test(url.protocol) && !url.username && !url.password
      }catch{return false}
    }
    function captureMap(value:unknown,images=false):Record<string,string>|undefined {
      if(value===undefined) return
      if(!record(value)) throw invalid()
      const result:Record<string,string>=Object.create(null)
      for(const [url,body] of Object.entries(value)){
        if(!isWebUrl(url) || typeof body!=='string' || (images && !/^data:image\//i.test(body))) throw invalid()
        result[url]=body
      }
      return result
    }
    let capture:unknown
    try { capture=JSON.parse(await file.text()) } catch { throw invalid() }
    if(!record(capture) || !isWebUrl(capture.url) || typeof capture.html!=='string' || !capture.html.trim()) throw invalid()
    const count=await add({
      url:capture.url,html:capture.html,images:captureMap(capture.images,true) ?? {},
      responses:captureMap(capture.responses),via:'bookmarklet',
    })
    status(`Added ✓ (${count} in queue)`)
    return
  }
  const bytes=await file.arrayBuffer()
  const zip=await JSZip.loadAsync(bytes)
  if(zip.file('META-INF/container.xml')) await save(file.name.replace(/\.epub$/i,''),bytes)
  else {
    const entries=zip.file(/\.epub$/i)
    if(!entries.length) throw Error('No books found.')
    for(const entry of entries) await save(entry.name.split('/').pop()!.slice(0,-5),await entry.async('arraybuffer'))
  }
}
$('open').onclick=()=>$('file').click()
$('file').onchange=()=>{
  const field=$('file')
  const file=field.files?.[0]
  field.value=''
  if(file) openFile(file).catch(report)
}
const dialog=document.querySelector('dialog')!
const reader=document.querySelector('iframe')!
let reading:Book | undefined
reader.onload=()=>{
  const close=reader.contentDocument?.getElementById('close-reader')
  if(close) close.onclick=()=>dialog.close()
  const save=reader.contentDocument?.getElementById('download-reader')
  const book=reading
  if(save && book) save.onclick=()=>download(book.bytes,book.title+'.epub')
}
dialog.onclose=()=>{
  reading=undefined
  reader.removeAttribute('srcdoc')
}
$('export').onclick=async()=>{
  if(!books.length) return status('No saved books yet.')
  const zip=new JSZip()
  books.forEach((b,i)=>zip.file(i+'/'+b.title.replace(/[\\/]/g,'_')+'.epub',b.bytes))
  download(await zip.generateAsync({type:'arraybuffer'}),'dala-library.zip')
}
$('add').onclick=()=>queueAction(()=>addLinks())
$('links').oninput=()=>$('links').removeAttribute('aria-invalid')
$('download').onclick=()=>queueAction(async()=>{
  await addLinks(true)
  await convert([...queue])
})
$('persist').onchange=()=>{
  persistent=$('persist').checked
  localStorage.setItem('dala:persist',String(persistent))
  if(!persistent) status('New pages stay in this tab. Keep it open.')
  else Promise.all([...queue.map(p=>records('queue',p)),...books.map(b=>records('books',b))]).catch(report)
}
async function loadQueue():Promise<Queued[]>{
  const pages:Queued[]=await records('queue')
  return pages.sort((a,b)=>(a.added??0)-(b.added??0))
}
async function start(){
  try {
    persistent=localStorage.getItem('dala:persist')!=='false'
    if(persistent) {
      queue=await loadQueue()
    }
    if(!params.has('receive')) books=await records('books')
  } catch {persistent=false;status('Storage unavailable. Keep this tab open.')}
  $('persist').checked=persistent
  render()
  if(channel) channel.onmessage=async()=>{if(persistent){queue=await loadQueue();render()}}
  if(!extension){
    const code=bookmarklet(new URL('index.html',location.href).href)
    $('bookmark').setAttribute('href',code)
    $('bookmark-code').value=code
    $('bookmark').onclick=e=>{
      e.preventDefault()
      $('install-status').textContent='Drag Add to Dala to the bookmarks bar, or copy the code below.'
    }
    $('copy').onclick=async()=>{
      try{
        await navigator.clipboard.writeText(code)
        $('install-status').textContent='Code copied. Paste it into the bookmark address.'
      }catch{
        const field=$('bookmark-code')
        const details=document.getElementById('bookmark-code-details') as HTMLDetailsElement
        details.open=true
        field.focus()
        field.select()
        $('install-status').textContent='Copy the selected code and paste it into the bookmark address.'
      }
    }
    if(params.has('receive')) receive(add,status)
    return
  }
  $('install').hidden=true
  $('install-link').hidden=true
  $('hint').textContent='Paste links or add tabs from the extension, then download your book.'
  $('checklist-help').textContent='Open each marked link, then add the page with the Dala extension.'
  const key=params.get('capture')
  if(!key?.startsWith('dalaCapture:')) return
  const api=(globalThis as any).browser ?? (globalThis as any).chrome
  const storage=api.storage.local
  const value=(await storage.get(key))[key]
  if(!value) throw Error('This page has expired. Add the page again.')
  const job:ExtensionJob|undefined='captures' in value?value:undefined
  const incoming=job?.captures ?? value
  const received:(Queued & {verification?:boolean})[]=Array.isArray(incoming)?incoming:[incoming]
  const pages=received.filter(page=>!page.verification)
  const checked=received.filter(page=>page.verification)
  if(job?.title) $('title').value=job.title
  if(job?.options){
    if(job.options.forumPages || job.options.maxForumPages) job.options.forum=true
    const saved=(await storage.get('savedOptions')).savedOptions
    form.apply(job.options,{...job.options.translation,llm_api_key:saved?.llm_api_key})
  }
  for(const p of pages) {
    if(!p.html && !params.has('download')) Object.assign(p,await prepareLink(p.url))
    p.via='extension'
    await add(p)
  }
  await storage.remove(key)
  history.replaceState(null,'',location.pathname)
  if(checked.length){
    const skipped=checked.map(page=>page.url).join(', ')
    return status(verificationAdvice+(received.length>1?' Check required for '+skipped+'. Other pages are in the queue.':''))
  }
  if(params.has('download')) await queueAction(async()=>{
    const options=form.read()
    const selected=options.feed?(await discoverFeedLinks(pages.map(p=>p.url),options,network)).map(url=>({url})):pages
    await convert(selected)
  })
  else status('Added ✓ ('+queue.length+' in queue)')
}
start().catch(report)
