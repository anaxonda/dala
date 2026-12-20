// Open the downloaded EPUBs through the public library UI, with no external requests.
// From web/: node real/reader.mjs <output directory> <book.epub> ...
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { basename,join } from 'node:path'

const [, ,out,...files]=process.argv
if(!files.length) throw Error('Expected output directory and at least one EPUB')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for(const file of files){
    const page=await browser.newPage({viewport:{width:1024,height:840}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*', route=>{
      const url=new URL(route.request().url())
      if(url.origin!=='https://dala.test'||!['/index.html','/app.js','/bitextual.js','/reader.js','/style.css'].includes(url.pathname)) return route.abort()
      return route.fulfill({path:'build/site'+url.pathname})
    })
    await page.goto('https://dala.test/index.html')
    await page.setInputFiles('#file',file)
    await page.getByRole('button',{name:'Read',exact:true}).click()
    const reader=page.frameLocator('iframe')
    const root=reader.locator('html[data-plain]')
    await root.waitFor()
    assert.equal(await reader.locator('#breaks:visible, [data-layout]:visible').count(),0)
    const details=reader.locator('.titlepage')
    const text=await details.innerText()
    assert.doesNotMatch(text,/\bUND\b|bitextual-epub/)
    console.log(file,text.slice(0,350))
    const stem=basename(file,'.epub')
    await page.screenshot({path:join(out,stem+'-title.png')})
    const entries=details.locator('nav a')
    assert.ok(await entries.count())
    for(let i=0;i<Math.min(2,await entries.count());i++){
      await entries.nth(i).click()
      const chapter=reader.locator('#c'+(i+1))
      await chapter.waitFor()
      await chapter.evaluate(node=>node.scrollIntoView({behavior:'instant'}))
      await page.screenshot({path:join(out,stem+'-chapter'+(i+1)+'.png')})
    }
    await page.setViewportSize({width:390,height:820})
    assert.equal(await root.evaluate(node=>node.scrollWidth<=node.clientWidth),true)
    await reader.getByRole('button',{name:'Close reader'}).click()
    await page.locator('dialog').waitFor({state:'hidden'})
    assert.deepEqual(errors,[])
    await page.close()
  }
} finally {await browser.close()}
