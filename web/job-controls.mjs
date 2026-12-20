import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {chromium} from 'playwright'
import JSZip from 'jszip'

const files={
  '/index.html':'text/html',
  '/app.js':'text/javascript',
  '/style.css':'text/css',
}
const server=createServer(async (request,response)=>{
  if(!Object.hasOwn(files,request.url)) return response.writeHead(404).end()
  response.setHeader('Content-Type',files[request.url])
  try {
    response.end(await readFile(new URL('build/site'+request.url,import.meta.url)))
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((resolve,reject)=>{
  server.once('error',reject)
  server.listen(0,'127.0.0.1',resolve)
})
const origin='http://127.0.0.1:'+server.address().port
const hn=id=>'https://news.ycombinator.com/item?id='+id
const fixture=id=>({
  id,title:'Offline story '+id,text:'<p>Original article '+id+' about stream markers.</p>',
})
const headers={
  'access-control-allow-origin':'*',
  'access-control-allow-headers':'authorization,content-type',
  'access-control-allow-methods':'POST,OPTIONS',
}
let browser
async function scenario(name,run) {
  const context=await browser.newContext()
  context.setDefaultTimeout(10000)
  const held=new Set()
  const broken=new Set()
  const unexpected=[]
  let translationRequests=0
  await context.route('**/*',async route=>{
    const {href,origin:target,pathname}=new URL(route.request().url())
    if(target===origin) return route.continue()
    if(target==='https://api.openai.com' && pathname==='/v1/chat/completions'){
      if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers})
      translationRequests++
      return route.fulfill({status:503,headers,json:{error:{message:'Offline translation failure'}}})
    }
    if(target==='https://hn.algolia.com'){
      const id=Number(pathname.match(/^\/api\/v1\/items\/(\d+)$/)?.[1])
      if(id){
        if(held.has(id)) return
        if(broken.has(id)) return route.fulfill({status:503,headers})
        return route.fulfill({headers,json:fixture(id)})
      }
    }
    if(target==='https://news.ycombinator.com' || target==='https://hacker-news.firebaseio.com'){
      return route.fulfill({status:503,headers})
    }
    unexpected.push(href)
    return route.abort()
  })
  const page=await context.newPage()
  await page.addInitScript(()=>{
    if(window!==top) return
    const native=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow')
    Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{
      ...native,
      get() {
        const view=native.get.call(this)
        if(view && this.title==='Print book'){
          view.print=()=>{
            window.printedChapter=view.document.querySelector('.print-chapter')?.textContent
            window.printedStyle=view.document.querySelector('style')?.textContent
            view.dispatchEvent(new Event('afterprint'))
          }
        }
        return view
      },
    })
  })
  try {
    await page.goto(origin+'/index.html')
    await page.locator('#bookmark[href]').waitFor()
    await run({page,held,broken,translations:()=>translationRequests})
    assert.deepEqual(unexpected,[])
    console.log(name+' passed')
  } finally {
    await context.close()
  }
}

async function add(page,id) {
  await page.locator('#links').fill(hn(id))
  await page.locator('#add').click()
  await page.locator('#queue li').filter({hasText:hn(id)}).getByText('Ready',{exact:true}).waitFor()
}

async function chapters(download) {
  const zip=await JSZip.loadAsync(await readFile(await (await download).path()))
  assert.equal(await zip.file('mimetype').async('text'),'application/epub+zip')
  return (await Promise.all(zip.file(/\.xhtml$/).map(entry=>entry.async('text')))).join('')
}

const requested=(page,id)=>page.waitForRequest('https://hn.algolia.com/api/v1/items/'+id)

try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
  await scenario('Cancel link loading',async ({page,held})=>{
    held.add(11)
    const request=requested(page,11)
    await page.locator('#links').fill(hn(11))
    await page.locator('#add').click()
    await request
    await page.locator('#cancel').click()
    await page.locator('#cancel').waitFor({state:'hidden'})
    assert.equal(await page.locator('#queue li').count(),0)
    assert.equal(await page.locator('#links').inputValue(),hn(11))
  })
  await scenario('Finish with ready pages',async ({page,held})=>{
    await add(page,21)
    held.add(22)
    const request=requested(page,22)
    await page.locator('#links').fill(hn(22))
    await page.locator('#download').click()
    await request
    await page.locator('#progress').waitFor()
    const download=page.waitForEvent('download')
    await page.locator('#finish').click()
    const book=await chapters(download)
    assert.match(book,/Original article 21/)
    assert.doesNotMatch(book,/Original article 22/)
  })
  await scenario('Retry a skipped source',async ({page,broken})=>{
    broken.add(31)
    await page.locator('#links').fill(hn(31))
    await page.locator('#download').click()
    await page.locator('#retry').waitFor()
    broken.delete(31)
    const download=page.waitForEvent('download')
    await page.locator('#retry').click()
    assert.match(await chapters(download),/Original article 31/)
  })
  await scenario('Export the original after translation fails',async ({page,translations})=>{
    await add(page,41)
    await page.locator('#settings > summary').click()
    await page.getByText('Translation and AI summary',{exact:true}).click()
    await page.locator('#translation').selectOption('llm')
    await page.locator('#language').fill('es')
    await page.locator('#llm-provider').selectOption('OpenAI')
    await page.locator('#model').fill('offline-translation')
    await page.locator('#key').fill('mock-key')
    await page.locator('#download').click()
    await page.locator('#original').waitFor()
    assert.equal(translations(),1)
    const download=page.waitForEvent('download')
    await page.locator('#original').click()
    assert.match(await chapters(download),/Original article 41/)
    assert.equal(translations(),1)
  })
  await scenario('Print a PDF',async ({page})=>{
    await add(page,51)
    await page.locator('#settings > summary').click()
    await page.locator('#format').selectOption('pdf')
    await page.locator('#size').selectOption('a4')
    await page.locator('#download').click()
    await page.waitForFunction(()=>Boolean(window.printedChapter))
    const result=await page.evaluate(()=>({chapter:window.printedChapter,style:window.printedStyle}))
    assert.match(result.chapter,/Original article 51/)
    assert.match(result.style,/@page\s*\{\s*size:\s*A4/i)
  })
} finally {
  await browser?.close()
  server.close()
}
