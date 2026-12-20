import type { ExtensionJob } from './extension-options.ts'
import JSZip from 'jszip'
import { extract } from './extract.ts'
import { makeBook } from './epub.ts'
import { createReaderHtml, READER_SCRIPT } from './vendor/reader.ts'
import { records, updateQueue, type Book } from './store.ts'
import { bookmarklet, receive } from './bookmarklet.ts'
import { translate } from './translate.ts'
import type { Capture, Article } from './types.ts'

const $ = (id:string)=>document.getElementById(id) as HTMLInputElement
const status = (s:string)=>{ $('status').textContent=s }
const params = new URLSearchParams(location.search)
const extension = /^(moz|chrome)-extension:$/.test(location.protocol)
const network = (url:string)=>{
  if (!/^https?:\/\//i.test(url)) throw Error('Only web links are supported.')
  return fetch(url,{credentials:extension?'include':'omit',signal:AbortSignal.timeout(20000)})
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
    state.textContent=needsCapture(page)?'Needs capture':'Ready'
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
    if(page.missing && page.missing>0){
      const warning=document.createElement('small')
      warning.textContent=omission(page.missing)+(extension?'. Try reloading the article.':'. Try adding this page with the extension.')
      row.append(warning)
    }
    const missingUrl=page.article?.missingLinkedArticle ?? page.missingLinkedArticle
    if(missingUrl && /^https?:\/\//i.test(missingUrl)){
      const warning=document.createElement('small')
      const articleLink=document.createElement('a')
      articleLink.href=missingUrl
      articleLink.target='_blank'
      articleLink.rel='noopener noreferrer'
      articleLink.textContent='Open linked article'
      warning.append('Hacker News discussion is ready. Dala couldn’t save the linked article. ',articleLink,
        extension?' and add it from the extension.':' and use Add to Dala to include it separately.')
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
      const html=await createReaderHtml(book.bytes)
      document.querySelector('iframe')!.srcdoc=html.replace('<html ', '<html data-book-id="'+book.id+'" ').replace('<script>'+READER_SCRIPT+'</script>','<script src="reader.js"></script>')
      document.querySelector('dialog')!.showModal()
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
  const page:Queued={url:href}
  if(extension || (url.hostname==='news.ycombinator.com' && /^\/item\/?$/.test(url.pathname))){
    try { page.article=await extract(page,network) }
    catch { /* Keep a checklist entry so the user can add the rendered page. */ }
  } else if (/^[\w-]+\.wikipedia\.org$/.test(url.hostname) && url.pathname.startsWith('/wiki/')){
    try {
      const res=await network(url.origin+'/api/rest_v1/page/html/'+url.pathname.slice(6))
      if(res.ok) page.html=await res.text()
    } catch { /* A failed fetch still belongs in the checklist. */ }
  }
  return page
}

async function addLinks(){
  const urls=readLinks($('links'))
  for(const href of urls){
    if(queue.some(page=>page.url===href && !needsCapture(page))) continue
    await add(await prepareLink(href))
  }
  $('links').value=''
  if(urls.size) status(queue.some(needsCapture)?'Check the queue for pages that need capture.':'Pages added.')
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

async function queueAction(run:()=>Promise<void>) {
  $('add').disabled=$('download').disabled=$('links').readOnly=true
  try {
    await run()
  } catch (error) {
    report(error)
  } finally {
    $('add').disabled=$('download').disabled=$('links').readOnly=false
  }
}

async function convert(pages:Queued[]) {
  if(!pages.length) throw Error('Add pages to the queue first.')
  if(!extension && pages.some(needsCapture)) throw Error('Open and add the pages marked “Needs capture” before downloading.')
  const provider=$('translation').value
  const language=$('language').value
  const chapters=[]
  for(const page of pages){
    status('Preparing '+page.url)
    let article=page.article ?? await extract(page,extension?network:undefined)
    if(provider) article=await translate(article,{provider,language,model:$('model').value,key:$('key').value,endpoint:$('endpoint').value})
    chapters.push({article,page})
  }
  const title=$('title').value.trim() || (chapters.length===1?chapters[0].article.title:'Dala reading list')
  const {bytes,missing,missingByChapter}=await makeBook(title,chapters,extension?network:undefined,provider?language:undefined)
  download(bytes,title+'.epub')
  for(const [index,page] of pages.entries()){
    const row=queue.find(q=>q.url===page.url && q.added===page.added)
    const count=missingByChapter[index]
    const missingLinkedArticle=chapters[index].article.missingLinkedArticle
    if(!row || ((row.missing??0)===count && row.missingLinkedArticle===missingLinkedArticle)) continue
    row.missing=count
    row.missingLinkedArticle=missingLinkedArticle
    if(persistent) await records('queue',row)
  }
  if(persistent) channel?.postMessage('queue')
  await save(title,bytes)
  status('EPUB ready.'+(missing?' '+omission(missing)+'.':''))
}

async function openFile(file:File) {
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
$('file').onchange=()=>{const f=$('file').files?.[0]; if(f) openFile(f).catch(report)}
const dialog=document.querySelector('dialog')!
const reader=document.querySelector('iframe')!
reader.onload=()=>{
  const close=reader.contentDocument?.getElementById('close-reader')
  if(close) close.onclick=()=>dialog.close()
}
dialog.onclose=()=>reader.removeAttribute('srcdoc')
$('export').onclick=async()=>{
  if(!books.length) return status('No saved books yet.')
  const zip=new JSZip()
  books.forEach((b,i)=>zip.file(i+'/'+b.title.replace(/[\\/]/g,'_')+'.epub',b.bytes))
  download(await zip.generateAsync({type:'arraybuffer'}),'dala-library.zip')
}
$('add').onclick=()=>queueAction(addLinks)
$('links').oninput=()=>$('links').removeAttribute('aria-invalid')
$('download').onclick=()=>queueAction(async()=>{
  await addLinks()
  await convert([...queue])
})
$('translation').onchange=()=>{
  const provider=$('translation').value
  $('key').value=''
  $('languages').hidden=!provider
  $('llm').hidden=provider==='google'
  $('local').hidden=provider!=='Local'
}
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
        $('install-status').textContent='Bookmarklet copied. Paste it into the bookmark address.'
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
  $('hint').textContent='Paste links or add pages from the Dala extension.'
  $('checklist-help').textContent='Dala couldn’t fetch these links. Open each page marked “Needs capture” and use the Dala extension to add it.'
  const key=params.get('capture')
  if(!key?.startsWith('dalaCapture:')) return
  const api=(globalThis as any).browser ?? (globalThis as any).chrome
  const storage=api.storage.local
  const value=(await storage.get(key))[key]
  if(!value) throw Error('Page capture expired. Add the page again.')
  const job:ExtensionJob|undefined='captures' in value?value:undefined
  const incoming=job?.captures ?? value
  const pages:Queued[]=Array.isArray(incoming)?incoming:[incoming]
  if(job?.title) $('title').value=job.title
  for(const p of pages) {
    if(!p.html && !params.has('download')) Object.assign(p,await prepareLink(p.url))
    await add(p)
  }
  await storage.remove(key)
  history.replaceState(null,'',location.pathname)
  if(params.has('download')) await queueAction(()=>convert(pages))
  else status('Added ✓ ('+queue.length+' in queue)')
}
start().catch(report)
