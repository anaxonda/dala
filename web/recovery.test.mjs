import {chromium} from 'playwright'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import JSZip from 'jszip'

const path=resolve('build/extension-chromium')
const source='https://publisher.example.org/story'
const html='<title>Resume trial</title><article>'+Array.from({length:65},(_,n)=>
  '<p>Paragraph '+n+' is a real piece of readable text with enough words to generate several separate batches for the translator.</p>').join('')+
  '<img src="https://publisher.example.org/one.png"><img src="https://publisher.example.org/two.png"></article>'
const picture=await readFile('../tests/fixtures/golden/generic/marker.png')
const resume=page=>page.getByRole('button',{name:'Resume',exact:true})
async function stored(page,kind){
  for(let i=0;i<100;i++){
    if(await page.evaluate(kind=>new Promise(resolve=>{
    const r=indexedDB.open('dala-jobs')
    r.onsuccess=()=>{
      const db=r.result
      const keys=db.transaction('parts').objectStore('parts').getAllKeys()
      keys.onsuccess=()=>resolve(keys.result.some(k=>k[1].startsWith(kind)))
      db.close()
    }
    }),kind)) return
    await page.waitForTimeout(125)
  }
  throw Error('No checkpoint '+kind+' '+await page.locator('#status').innerText())
}

test('restore translation after tab closure and picture bytes after profile restart', {timeout:95000},async()=>{
  const profile=await mkdtemp(join(tmpdir(),'dala-restart-'))
  let context, page, stage=0, articleCalls=0, firstImage=0
  const batches=[]
  async function open(){
    if(!context){
      context=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',
        args:['--disable-extensions-except='+path,'--load-extension='+path]})
      context.setDefaultTimeout(15000)
      await context.route('https://**/*',async route=>{
        const request=route.request()
        if(request.url()===source){
          articleCalls++
          return route.fulfill({contentType:'text/html',body:html})
        }
        if(request.url().endsWith('/chat/completions')){
          const items=JSON.parse(request.postDataJSON().messages.at(-1).content).items
          if(!stage && batches.length) return
          batches.push(items[0])
          return route.fulfill({json:{choices:[{message:{content:JSON.stringify(items.map(s=>'Translated '+s))}}]}})
        }
        if(request.url().endsWith('one.png')) firstImage++
        else if(request.url().endsWith('two.png') && stage===1) return
        if(request.url().endsWith('.png')) return route.fulfill({contentType:'image/png',body:picture})
        return route.abort()
      })
    }
    const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker')
    page=await context.newPage()
    await page.goto(new URL('app/index.html',worker.url()).href)
    await page.waitForFunction(()=>document.querySelector('#install')?.hidden)
    await page.evaluate(()=>{document.querySelectorAll('details').forEach(x=>x.open=true)})
  }
  try{
    await open()
    await page.fill('#links',source)
    await page.selectOption('#translation','llm')
    await page.fill('#language','es')
    await page.fill('#key','fixture-credential')
    await page.click('#download')
    await stored(page,'translation:')
    await page.close()
    stage=1
    await open()
    await resume(page).waitFor()
    assert.equal(await page.inputValue('#key'),'')
    await page.evaluate(()=>{document.querySelector('#key').value='fixture-credential'})
    await resume(page).click()
    await stored(page,'image:')
    await context.close()
    context=undefined
    stage=2
    await open()
    await resume(page).waitFor()
    page.on("pageerror",e=>console.log(e.message))
    const file=page.waitForEvent('download')
    await resume(page).click()
    const zip=await JSZip.loadAsync(await readFile(await (await file).path()))
    assert.ok(Object.keys(zip.files).some(x=>x.startsWith('img')))
    assert.ok(batches.length>1)
    assert.equal(new Set(batches).size,batches.length)
    assert.equal(articleCalls,1)
    assert.equal(firstImage,1)
    await resume(page).waitFor({state:'detached'})
    console.log('Completed batches reused',batches.length,'article requests',articleCalls,'first image requests',firstImage)
  }finally{
    await context?.close()
    await rm(profile,{recursive:true,force:true})
  }
})
