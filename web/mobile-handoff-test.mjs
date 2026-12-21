// Exercise the installed code under a real touch event. Refuse late opens
// even when headless Chromium's own popup policy would be more permissive.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,devices,webkit} from 'playwright'

const library=new URL('./build/site/lib/',import.meta.url)
const shell='https://shell.example/epub-tools/'
const article='https://publisher.example/post'
const assets=new Map()
for(const file of ['capture.js','dala.js']) assets.set(shell+file,await readFile(new URL(file,library)))
const iphone=process.argv.includes('webkit')
const profile=iphone?'iPhone 13':'Pixel 7'
const browser=iphone?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
try {
  for (const blocked of [false,true]) {
    const context=await browser.newContext({...devices[profile]})
    context.setDefaultTimeout(20000)
    await context.route('**/*', route=>{
      const url=route.request().url()
      if(assets.has(url)) return route.fulfill({contentType:'text/javascript',body:assets.get(url)})
      if(url.startsWith(shell)) return route.fulfill({contentType:'text/html',body:`
        <script type="module">
          import {receive,bookmarklet} from './dala.js'
          receive(page=>window.page=page)
          window.bookmark=bookmarklet('${shell}')
        </script>`})
      if(url===article) return route.fulfill({contentType:'text/html',body:
        '<meta name="viewport" content="width=device-width"><button>Capture</button><article>Mobile example.</article>'})
      return route.abort()
    })
    const queue=await context.newPage()
    await queue.goto(shell)
    await queue.waitForFunction(()=>window.bookmark)
    const code=decodeURIComponent((await queue.evaluate(()=>window.bookmark)).slice(11))
    const page=await context.newPage()
    await page.goto(article)
    await page.evaluate(({code,blocked})=>{
      const nativeOpen=window.open.bind(window)
      window.opens=[]
      window.open=(...args)=>{
        const active=navigator.userActivation.isActive
        window.opens.push(active)
        if(!active || (blocked && window.opens.length===1)) return null
        return nativeOpen(...args)
      }
      document.querySelector('button').onclick=()=>{
        const delay=window.setTimeout.bind(window)
        // Stretch settlePage's first quiet interval beyond transient activation.
        if(!blocked) window.setTimeout=(fn,ms,...args)=>{
          if(ms>0 && ms<=50){
            window.setTimeout=delay
            return delay(()=>{window.expired=!navigator.userActivation.isActive;fn(...args)},5500)
          }
          return delay(fn,ms,...args)
        }
        ;(0,eval)(code)
      }
    },{code,blocked})
    const start=Date.now()
    await page.getByText('Capture',{exact:true}).tap()
    const button=page.getByRole('button',{name:'Add to epub-tools'})
    if(blocked) await button.tap()
    await queue.waitForFunction(()=>window.page)
    assert.equal(await queue.evaluate(()=>window.page.url),article)
    assert.equal(await button.count(),0)
    assert.deepEqual(await page.evaluate(()=>window.opens),blocked?[true,true]:[true])
    if(!blocked) {
      assert.ok(Date.now()-start>=5500)
      assert.equal(await page.evaluate(()=>window.expired),true)
    }
    console.log(profile,blocked?'popup fallback':'expired activation',Date.now()-start,'ms passed')
    await context.close()
  }
} finally { await browser.close() }
