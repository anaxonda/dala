import {fromPdf,isPdf,readPdf} from './pdf.ts'
import {isPdfUrl} from './pdf-source.ts'
import { hiddenJob, host, extensionStorage } from './job-client.ts'
import { draft, drafts, checkpoint, discard, restore, snapshot, savedImage, part, storePart, type Draft } from './jobs.ts'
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
import { inLayout } from './bilingual.ts'
import { summarize, translate, type TranslationDisplay } from './translate.ts'
import { relay, type RelayError } from "./relay.ts"
import { extensionNetwork } from "./extension-network.ts"
import type { Capture, Article } from './types.ts'
import { youtubeFrames, youtubeVideoId } from './video.ts'

const $ = (id:string)=>document.getElementById(id) as HTMLInputElement
const status = (s:string)=>{ $('status').textContent=s }
const params = new URLSearchParams(location.search)
const extension = /^(moz|chrome)-extension:$/.test(location.protocol)
// Firefox for Android drops a save that a page asks for as it opens: show the
// progress and the finished book at the top, saved with a tap.
const tapToSave = extension && !params.has('hidden') && params.has('download') && /Android/.test(navigator.userAgent)
const form=optionsForm(extension,status)
const publicSite = location.origin === 'https://anaxonda.github.io' && /^\/dala(?:\/|$)/.test(location.pathname)
const archiveDates = new Set<string>()
const relaySources = new Map<string,NonNullable<Capture['relaySource']>>()
function snapshotDate(timestamp:string) {
  return timestamp.slice(0,4)+'-'+timestamp.slice(4,6)+'-'+timestamp.slice(6,8)+' '+timestamp.slice(8,10)+':'+timestamp.slice(10,12)+' UTC'
}
function showSnapshot(timestamp:string) {
  archiveDates.add(snapshotDate(timestamp))
  $('relay-source').textContent = 'Wayback Machine snapshot · '+[...archiveDates].join(', ')
  $('relay-source').hidden = false
}
function relayError(error:RelayError) {
  if (error.code === 'relay-unavailable') return
  $('relay-error').textContent = error.message
  $('relay-error').hidden = false
}
const publicFetcher = publicSite ? import('./relay-config.js').then(({relayConfig}) => {
  if (!relayConfig.url || !relayConfig.turnstileSiteKey) return
  return relay({...relayConfig, onSource: ({timestamp}) => showSnapshot(timestamp), onError: relayError})
}).catch(() => undefined) : Promise.resolve(undefined)
const network = async (url:string,image=false)=>{
  checkJob()
  if (!/^https?:\/\//i.test(url)) throw Error('Only web links are supported.')
  const signal = controller?.signal ?? new AbortController().signal
  const primary = queue.some(page=>page.url===url) || $('links').value.trim().split(/\s+/).includes(url)
  const fallback = await publicFetcher
  const response = extension ? await extensionNetwork(url,{
    signal, image, primary, includeCookies:$('includeCookies').checked,
    openBlocked:$('openBlocked').checked, onRelayError:relayError,
  }) : fallback ? await fallback(url,{signal}) :
    await fetch(url,{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),referrerPolicy:'no-referrer'})
  const source = response.headers.get('X-Relay-Source')
  if (source==='live' || (source && /^wayback;\d{14}$/.test(source))) {
    if (source!=='live') showSnapshot(source.slice(8))
    if (!image) {
      relaySources.set(url,source as NonNullable<Capture['relaySource']>)
      const page = queue.find(item=>item.url===url)
      if (page && page.relaySource!==source) {
        page.relaySource=source as NonNullable<Capture['relaySource']>
        if (persistent) await records('queue',page)
        render()
      }
    }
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
  return !page.html && !page.article && !page.pdf?.length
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
    if(page.pdf && new URL(page.url).hostname==='local.invalid'){
      link.removeAttribute('href')
      link.textContent=page.title || 'PDF'
    }
    const state=document.createElement('span')
    state.className='queue-state'
    state.textContent=needsCapture(page)?'Open to add':'Ready'
    const source=document.createElement('div')
    source.className='queue-source'
    source.append(state,link)
    if (page.relaySource==='live' || /^wayback;\d{14}$/.test(page.relaySource ?? '')) {
      const label = document.createElement('small')
      label.textContent = page.relaySource==='live' ? 'Via public relay' : 'Wayback snapshot · '+snapshotDate(page.relaySource!.slice(8))
      source.append(label)
    }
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
    row.append(title,action('Read',()=>openBook(book)),action('Save EPUB',()=>saveBook(book)),action('Remove',async()=>{
      await records('books',book.id).catch(e=>{ if(persistent) throw e })
      books=books.filter(b=>b!==book)
      render()
    }))
    return row
  }))
}
async function add(page:Queued) {
  if (!/^https?:\/\//i.test(page.url)) throw Error('Use an HTTP or HTTPS page.')
  if(page.pdfUrl && !page.pdf && page.via==='bookmarklet'){
    Object.assign(page,await prepareLink(page.url),{via:'bookmarklet'})
  }
  const i=queue.findIndex(p=>p.url===page.url)
  if(i>=0 && needsCapture(page) && !needsCapture(queue[i])) return queue.length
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
  page.relaySource ??= relaySources.get(page.url)
  page.added=queue[i]?.added ?? Date.now()
  if(persistent) await records('queue',page)
  if(i>=0) queue[i]=page
  else queue.push(page)
  channel?.postMessage('queue')
  render()
  return queue.length
}
async function openBook(book:Book) {
  reader.srcdoc=await bookReaderHtml(book,extension)
  reading=book
  dialog.showModal()
}
function showMaking() {
  const panel=document.createElement('section')
  panel.id='made'
  const heading=document.createElement('h2')
  heading.textContent='Making your book'
  panel.append(heading,$('progress'),$('status'),document.querySelector('.job-actions')!)
  $('hint').parentElement!.prepend(panel)
}
function showMade(book:Book) {
  const panel=$('made')
  panel.querySelector('h2')!.textContent='Your book is ready'
  const buttons=document.createElement('div')
  buttons.className='row'
  const saving=action('Save EPUB',()=>saveBook(book))
  saving.className=''
  buttons.append(saving,action('Read',()=>openBook(book)))
  panel.querySelector('.row')?.remove()
  panel.querySelector('h2')!.after(buttons)
}
async function saveBook(book:Book) {
  download(await inLayout(book.bytes,book.display),book.title+'.epub')
}
async function save(title:string,bytes:ArrayBuffer,display?:TranslationDisplay) {
  const book:Book={title,bytes,id:crypto.randomUUID(),...(display && {display})}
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
    let documentResponse:Response|undefined
    try {
      page.article=await extract(page,async target=>{
        const response=await network(target)
        if(target===href && response.ok && isPdf(response)){
          documentResponse=response
          throw Error('PDF')
        }
        if(response.ok && new URL(target).hostname==='hn.algolia.com'){
          page.responses={[target]:await response.clone().text()}
        }
        return response
      })
    }
    catch { /* Keep a checklist entry so the user can add the rendered page. */ }
    if(documentResponse) return readPdf(documentResponse,{url:href,signal:controller?.signal})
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
      if(response.ok && isPdf(response)) return readPdf(response,{url:href,signal:controller?.signal})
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
  relaySources.clear()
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
    controller?.abort()
    controller=undefined
    $('queue').removeAttribute('aria-busy')
    $('add').disabled=$('download').disabled=$('links').readOnly=false
    $('cancel').hidden=$('finish').hidden=progress.hidden=true
    await showDrafts().catch(report)
  }
}

async function showDrafts(){
  if(hiddenJob || !persistent || params.has('receive')) return
  const section=$('resumable')
  section.replaceChildren()
  for(const job of await drafts()){
    const row=document.createElement('p')
    row.append('Unfinished book · '+(job.fields.title || job.pages[0]?.url || 'Reading list')+' ',
      action('Resume',()=>queueAction(()=>resume(job))),
      action('Discard',async()=>{
        await exclusive(job.id,()=>discard(job.id))
        await showDrafts()
      }))
    section.append(row)
  }
}
async function exclusive(id:string,run:()=>Promise<unknown>){
  if(!navigator.locks) return void await run()
  await navigator.locks.request('dala-job-'+id,{ifAvailable:true},async lock=>{
    if(!lock) throw Error('This book is already being prepared.')
    await run()
  })
}
async function resume(job:Draft){
  const provider=$('llm-provider').value
  restore(job.fields)
  if(provider!==$('llm-provider').value) $('key').value=''
  // Never restore a provider credential from IndexedDB, or send it to another endpoint.
  if(extension && !['Local','Anthropic'].includes($('llm-provider').value)){
    const {savedOptions}=await extensionStorage().get('savedOptions')
    if(!$('key').value && savedOptions?.llm_provider?.toLowerCase()===$('llm-provider').value.toLowerCase()){
      $('key').value=savedOptions.llm_api_key || ''
    }
  }
  await convert(job.pages,job.original,job)
}

async function convert(pages:Queued[],original=false,previous?:Draft) {
  if(!pages.length || !persistent) return buildBook(pages,original)
  if(!extension && pages.some(needsCapture) && !form.read().archive) return buildBook(pages,original)
  const fields=snapshot()
  const job:Draft=previous ?? {id:crypto.randomUUID(),pages,original,fields,created:Date.now(),
    automatic:extension && !fields.translation && !fields['ai-summary'] && fields.format==='epub' &&
      pages.every(p=>p.html) && fields.images==='none' && !fields.hnComments && !fields.archive && !fields.forum}
  await exclusive(job.id,async()=>{
    if(previous && !await draft(job.id)) throw Error('This book has already finished.')
    if(!previous) await checkpoint(job)
    const handoff=()=>{
      if(!controller?.signal.aborted) void host('continue',{id:job.id}).catch(()=>{})
    }
    if(extension && !hiddenJob && fields.format==='epub' && !fields.translation && !fields['ai-summary']){
      window.addEventListener('pagehide',handoff,{once:true})
    }
    try {
      await buildBook(pages,original,job)
      await discard(job.id)
    }catch(error){
      if(controller?.signal.aborted) await discard(job.id)
      else await checkpoint({...job,automatic:false})
      throw error
    }finally{
      window.removeEventListener('pagehide',handoff)
      channel?.postMessage('jobs')
    }
  })
}

async function buildBook(pages:Queued[],original=false,job?:Draft) {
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
  options.translation.jobId=job?.id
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
      if(extension && options.thumbnails && !options.noImages && !options.commentsOnly &&
          youtubeVideoId(new URL(page.url)) && !youtubeFrames(page.url,page.images).length){
        const api=(globalThis as any).browser ?? (globalThis as any).chrome
        const result=await api.runtime.sendMessage({action:'dala-video-frames',url:page.url}).catch(()=>undefined)
        checkJob()
        if(result?.images) page.images={...page.images,...result.images}
      }
      if(!page.pdf && !page.html && (page.pdfUrl || isPdfUrl(page.url))){
        const saved=job && await part<Capture>(job.id,'pdf:'+i)
        const pdf=saved || await prepareLink(page.url)
        if(!pdf.pdf && needsCapture(pdf)) throw Error('Save the PDF and open the file in Dala.')
        if(job && !saved) await storePart(job.id,'pdf:'+i,pdf)
        Object.assign(page,pdf,{via:page.via})
      }
      if(page.pdf?.length){
        for(const [index,source] of page.pdf.entries()){
          checkJob()
          let article=source
          try {
            if(!original && options.summary){
              const key='summary:'+i+':pdf:'+index
              const saved=job && await part<Article>(job.id,key)
              article=saved || await summarize(article,options.translation,controller?.signal)
              if(job && !saved) await storePart(job.id,key,article)
            }
            if(translateBook) article=await translate(article,options.translation,controller?.signal)
          }catch(error){
            checkJob()
            originalPages=pages
            $('original').hidden=false
            throw error
          }
          chapters.push({article,page})
        }
        continue
      }
      // HN's CSP can leave the bookmarklet with only the displayed thread.
      // Its public API can still provide structured replies from the site.
      const hn=new URL(page.url).hostname==='news.ycombinator.com'
      const target=page.article?.linkedArticle?.url
      const reuse=page.article && !customize && !(target && links.find(target))
      const chapterKey='chapter:'+i
      const done=job && await part<{article:Article,linked?:string,images?:Capture['images']}>(job.id,chapterKey)
      if(done){
        if(done.images) page.images=done.images
        chapters.push({article:done.article,page:links.attach(page,pages.find(p=>p.url===done.linked))})
        continue
      }
      const saved=job && await part<{source:Article,linked?:string}>(job.id,'source:'+i)
      if(saved?.linked) linked=pages.find(p=>p.url===saved.linked)
      const source=saved?saved.source:reuse?page.article!:
        await extractWithContent(page,{...options,findLinked:links.find,onLinked:item=>{linked=item}},extension || customize || hn || !page.html || (page.via==='paste' && await publicFetcher)?network:undefined)
      checkJob()
      if(job && !saved) await storePart(job.id,'source:'+i,{source,linked:linked?.url})
      let article=source
      if(!original && (options.summary || translateBook)){
        try {
          if(options.summary){
            const summary=job && await part<Article>(job.id,'summary:'+i)
            article=summary || await summarize(article,options.translation,controller?.signal)
            if(job && !summary) await storePart(job.id,'summary:'+i,article)
          }
          if(translateBook) article=await translate(article,options.translation,controller?.signal)
        } catch(error) {
          checkJob()
          originalPages=pages
          $('original').hidden=false
          throw error
        }
      }
      checkJob()
      if(job) await storePart(job.id,chapterKey,{article,linked:linked?.url,images:page.images})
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
  const title=$('title').value.trim() || (pages.length===1 && pages[0].pdf && pages[0].title) || (chapters.length===1?chapters[0].article.title:'Dala reading list')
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
    const response=job?await savedImage(job.id,url,()=>network(url,true)):await network(url,true)
    if(response.status===429) limited.add(hostname)
    return response
  }
  const {bytes,missing,missingByChapter}=await makeBook(title,chapters,images,lang,options)
  checkJob()
  if(job?.automatic) await checkpoint({...job,automatic:false})
  const pdf=options.outputFormat==='pdf'
  // My books keeps every translation under its paragraph, which the reader can
  // show any way; the file saved has the layout chosen.
  const display=translateBook?options.translation.display:undefined
  const file=pdf && display==='popup_footnote'?bytes:await inLayout(bytes,display)
  if(pdf) await printBook(file,options.pdfPageSize)
  else if(hiddenJob) {
    const url=URL.createObjectURL(new Blob([file],{type:'application/epub+zip'}))
    const name=(title.replace(/[\\/:*?"<>|]/g,'_').replace(/^\.+/,'').slice(0,120)||'Dala')+'.epub'
    await host('save',{url,name})
  } else if(!tapToSave) download(file,title+'.epub')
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
  await save(title,bytes,display)
  if(tapToSave && !pdf) showMade(books[0])
  status((pdf?'Choose Save as PDF in the print dialog.':'EPUB ready.')+(missing?' '+omission(missing)+'.':'')+
    (retryPages.length?' Skipped '+retryPages.length+' pages. Retry to make a separate book.':''))
}

async function openFile(file:File) {
  if(file.type==='application/pdf' || /\.pdf$/i.test(file.name)){
    if(file.size>50_000_000) throw Error('Choose a PDF up to 50 MB.')
    const count=await add(await fromPdf(await file.arrayBuffer(),{name:file.name,onProgress:(_,__,message)=>status(message)}))
    status('PDF added ✓ ('+count+' in queue)')
    return
  }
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
    if(record(capture) && isWebUrl(capture.url) && capture.pdfUrl===true){
      await add({url:capture.url,pdfUrl:true,via:'bookmarklet'})
      status('PDF link added.')
      return
    }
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
  if(save && book) save.onclick=()=>void saveBook(book).catch(report)
}
dialog.onclose=()=>{
  reading=undefined
  reader.removeAttribute('srcdoc')
}
$('export').onclick=async()=>{
  if(!books.length) return status('No saved books yet.')
  const zip=new JSZip()
  for(const [i,b] of books.entries()) zip.file(i+'/'+b.title.replace(/[\\/]/g,'_')+'.epub',await inLayout(b.bytes,b.display))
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
  if(!persistent) { $('resumable').replaceChildren(); status('New pages stay in this tab. Keep it open.') }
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
  if(channel) channel.onmessage=async event=>{
    if(event.data==='jobs') return showDrafts()
    if(persistent){queue=await loadQueue();books=await records('books');render()}
  }
  if(persistent) await showDrafts().catch(report)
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
  const storage=extensionStorage()
  const {savedOptions:saved,dalaAnthropic:anthropic,browserOpenBlocked}=await storage.get(['savedOptions','dalaAnthropic','browserOpenBlocked'])
  $('openBlocked').checked=browserOpenBlocked!==false
  $('openBlocked').onchange=()=>storage.set({browserOpenBlocked:$('openBlocked').checked})
  const key=params.get('capture')
  form.applyTranslation(anthropic?.enabled?saved ?? {}:{},anthropic ?? {})
  const pending=params.get('resume')
  if(hiddenJob && pending){
    const job=await draft(pending)
    if(job && (job.automatic || params.has('continued'))) return queueAction(()=>resume(job))
    return
  }
  if(!key?.startsWith('dalaCapture:')) return
  const value=(await storage.get(key))[key]
  if(!value) throw Error('This page has expired. Add the page again.')
  const job:ExtensionJob|undefined='captures' in value?value:undefined
  const incoming=job?.captures ?? value
  const received:(Queued & {verification?:boolean})[]=Array.isArray(incoming)?incoming:[incoming]
  const pages=received.filter(page=>!page.verification || job?.options.openBlocked)
  const checked=received.filter(page=>page.verification && !job?.options.openBlocked)
  if(job?.title) $('title').value=job.title
  if(job?.options){
    if(job.options.forumPages || job.options.maxForumPages) job.options.forum=true
    form.apply(job.options,{...job.options.translation,llm_api_key:saved?.llm_api_key},anthropic ?? {})
  }
  for(const p of pages) {
    if(!p.html && !params.has('download')) Object.assign(p,await prepareLink(p.url))
    p.via='extension'
    await add(p)
  }
  await storage.remove(key)
  if(!hiddenJob) history.replaceState(null,'',location.pathname)
  if(checked.length){
    const skipped=checked.map(page=>page.url).join(', ')
    return status(verificationAdvice+(received.length>1?' Check required for '+skipped+'. Other pages are in the queue.':''))
  }
  if(tapToSave) showMaking()
  if(params.has('download')) await queueAction(async()=>{
    const options=form.read()
    const selected=options.feed?(await discoverFeedLinks(pages.map(p=>p.url),options,network)).map(url=>({url})):pages
    await convert(selected)
  })
  else status('Added ✓ ('+queue.length+' in queue)')
}
start().catch(report).finally(()=>{
  if(hiddenJob) void host('done',{error:!$('status').textContent?.startsWith('EPUB ready.')})
})
