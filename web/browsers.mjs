import {chromium, firefox, webkit} from 'playwright'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

const serve=async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname
  const asset=path==='/media/marker.png'?'marker.png':'page.html'
  const site=/^\/(index.html|app.js|reader.js|style.css)$/.test(path)
  const file=site?'build/site'+path:'../tests/fixtures/golden/generic/'+asset
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html')
  res.end(await readFile(file))
}
const server=createServer(serve), articles=createServer(serve)
await new Promise(resolve=>articles.listen(8798,"127.0.0.1",resolve))
await new Promise(resolve=>server.listen(8797,'127.0.0.1',resolve))
const origin='http://127.0.0.1:8797'
try {
  for(const engine of [chromium,firefox,webkit]){
    if(process.argv.length>2&&!process.argv.includes(engine.name()))continue
    let browser
    try {
      browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM||'/usr/bin/chromium'}:{})
      for(const width of [1280,390]){
        const context=await browser.newContext({viewport:{width,height:820}})
        context.setDefaultTimeout(10000)
        context.on('page',p=>p.on('pageerror',e=>console.error(e.message)))
        const site=await context.newPage()
        await site.goto(origin+'/index.html')
        await site.waitForSelector('#bookmark[href]')
        const code=await site.locator('#bookmark').getAttribute('href')
        const page=await context.newPage()
        for(const name of ['second','first']){
          await page.goto('http://127.0.0.1:8798/'+name)
          const popup=context.waitForEvent('page')
          await page.evaluate(code=>{location.href=code},code)
          const receiver=await popup
          await receiver.waitForEvent('close')
        }
        await site.reload()
        await site.waitForSelector('#queue li:nth-child(2)')
        assert.match(await site.locator('#queue a').first().innerText(),/second/)
        assert.equal(await site.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
        await site.fill('#title','Streams & rivers')
        const downloaded=site.waitForEvent('download')
        await site.click('#download')
        const zip=await JSZip.loadAsync(await readFile(await (await downloaded).path()))
        assert.equal(await zip.file('mimetype').async('text'),'application/epub+zip')
        assert.match(await zip.file('c1.xhtml').async('text'),/marker/i)
        assert.ok(zip.file('img0.png'))
        await site.reload()
        await site.getByText('Read',{exact:true}).click()
        await site.frameLocator('iframe').locator('body').getByText(/stream markers/i).first().waitFor({state:'attached'})
        await site.click('#close')
        const exported=site.waitForEvent('download')
        await site.click('#export')
        const library=await (await exported).path()
        await site.locator('#books button').last().click()
        await site.waitForSelector('#books li',{state:'detached'})
        await site.setInputFiles('#file',library)
        await site.waitForSelector('#books li')
        await context.close()
        console.log(engine.name(),width,'passed')
      }
    } catch(e){console.error(engine.name(),e);process.exitCode=1}
    finally{await browser?.close()}
  }
}finally{server.close();articles.close()}
