import {chromium, firefox, webkit} from 'playwright'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

const serve=async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname
  if(path==='/media/omitted.png' || path==='/media/variant.png'){
    res.writeHead(404).end()
    return
  }
  const asset=path.startsWith('/media/marker')?'marker.png':'page.html'
  const site=/^\/(index.html|app.js|capture.js|bitextual.js|reader.js|style.css)$/.test(path)
  const file=site?'build/site'+path:'../tests/fixtures/golden/generic/'+asset
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html')
  if(path==='/isolated') res.setHeader('Cross-Origin-Opener-Policy','same-origin')
  const body=await readFile(file)
  if(path==='/second') {
    res.end(body.toString().replace('</article>', [
      '<figure><img src="/media/omitted.png" alt="Missing illustration"></figure>',
      '<figure><img src="/media/marker-alt.png" srcset="/media/variant.png 2x" alt="Fallback illustration"></figure>',
      '<a rel="next" href="/next">Next</a></article>',
    ].join('')))
  } else res.end(body)
}
const server=createServer(serve), articles=createServer(serve)
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)))
const [sitePort,articlePort]=await Promise.all([listen(server),listen(articles)])
const origin='http://127.0.0.1:'+sitePort
const articleOrigin='http://127.0.0.1:'+articlePort
try {
  for(const engine of [chromium,firefox,webkit]){
    if(process.argv.length>2&&!process.argv.includes(engine.name()))continue
    let browser
    try {
      browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM||'/usr/bin/chromium'}:{})
      for(const width of [1280,390]){
        const touch=width===390
        const context=await browser.newContext({viewport:{width,height:820},hasTouch:touch})
        context.setDefaultTimeout(10000)
        await context.route("https://**/*",route=>route.abort())
        context.on('page',p=>p.on('pageerror',e=>console.error(e.message)))
        // Record the receipt before the one-second timer closes the receiver.
        // Polling a background tab with requestAnimationFrame can miss it on WebKit.
        await context.addInitScript(()=>{
          if(!location.search.includes('receive=')) return
          new MutationObserver(()=>{
            const message=document.querySelector('#status')?.textContent
            if(message?.includes('Added ✓')) localStorage.setItem('test-receipt',JSON.stringify({
              message,notice:document.querySelector('#queue li')?.textContent
            }))
          }).observe(document,{subtree:true,childList:true})
        })
        const site=await context.newPage()
        await site.goto(origin+'/index.html')
        await site.waitForSelector('#bookmark[href]')
        assert.equal(await site.locator('#settings').evaluate(el=>el.open),false)
        assert.equal(await site.locator('#queue-panel button:visible:not(.secondary)').count(),1)
        await site.selectOption('#format','pdf')
        await site.locator('#size').waitFor()
        assert.equal(await site.locator('#download').innerText(),'Print / Save as PDF')
        await site.selectOption('#format','epub')
        assert.equal(await site.locator('#size').isVisible(),false)
        assert.equal(await site.locator('#download').innerText(),'Download EPUB')
        const code=await site.locator('#bookmark').getAttribute('href')
        console.log(engine.name(),width,'bookmarklet bytes',Buffer.byteLength(code))
        assert.equal(await site.locator('#bookmark').getAttribute('draggable'),'true')
        for(const details of ['iPhone and iPad · Safari','Android · Chrome']){
          await site.getByText(details,{exact:true}).click()
          await site.locator('details[open] ol').last().waitFor()
          await site.getByText(details,{exact:true}).click()
        }
        await site.evaluate(()=>{
          Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(Error('Denied'))}})
        })
        await site.click('#copy')
        await site.locator('#bookmark-code').waitFor()
        assert.equal(await site.locator('#bookmark-code').inputValue(),code)
        assert.equal(await site.locator('#bookmark-code').evaluate(field=>field.selectionEnd-field.selectionStart),code.length)
        assert.match(await site.locator('#install-status').innerText(),/Copy the selected code/)
        const page=await context.newPage()
        await page.addInitScript(touch=>{
          if(!touch) return
          const media=window.matchMedia.bind(window)
          window.matchMedia=query=>query==='(pointer: coarse)'?{matches:true}:media(query)
          Object.defineProperty(navigator,'maxTouchPoints',{value:1})
          Object.defineProperty(navigator,'userActivation',{value:{isActive:false}})
        },touch)
        const run=async()=>{
          await page.evaluate(code=>{location.href=code},code)
          if(touch) await page.getByRole('button',{name:'Open Dala to add this page'}).click()
        }
        for(const name of ['second','first']){
          await page.goto(articleOrigin+'/'+name)
          const loaded=[]
          page.on('response',response=>loaded.push(new URL(response.url()).pathname))
          const popup=context.waitForEvent('page')
          await run()
          const receiver=await popup
          const closed=receiver.waitForEvent('close')
          if(name==='second' && touch){
            assert.ok(loaded.includes('/next'), 'same-site page collected before opening Dala')
            assert.ok(loaded.includes('/media/marker.png'), 'lazy image collected before opening Dala')
            assert.ok(loaded.includes('/media/marker-alt.png'), 'working fallback fetched before opening Dala')
          }
          await closed
          const receipt=await site.evaluate(()=>JSON.parse(localStorage.getItem('test-receipt')))
          assert.ok(receipt.message.includes(`Added ✓ (${name==='second'?1:2} in queue)`),receipt.message)
          assert.match(receipt.notice,/1 image left out/)
        }
        await site.reload()
        await site.waitForSelector('#queue li:nth-child(2)')
        assert.match(await site.locator('#queue a').first().innerText(),/second/)
        assert.match(await site.locator('#queue li').first().innerText(),/1 image left out/)
        assert.equal(await site.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
        const isolated=articleOrigin+'/isolated'
        await page.goto(isolated)
        const isolatedPopup=context.waitForEvent('page')
        await run()
        const blocked=await isolatedPopup
        await blocked.getByText(/site blocked the bookmark/).waitFor()
        assert.equal(await blocked.evaluate(()=>window.opener),null)
        const localFile=page.waitForEvent('download')
        await page.getByText('Save page for Dala',{exact:true}).click()
        const captureFile=await localFile
        const capture=JSON.parse(await readFile(await captureFile.path(),'utf8'))
        assert.equal(capture.url,isolated)
        assert.match(capture.html,/<article/)
        assert.ok(Object.values(capture.images).some(src=>src.startsWith('data:image/png')))
        await blocked.locator('#file').setInputFiles({
          name:'bad.dala',mimeType:'application/json',buffer:Buffer.from('{"url":"javascript:alert(1)"}'),
        })
        await blocked.getByText('This .dala file is invalid.',{exact:false}).waitFor()
        await blocked.locator('#file').setInputFiles({
          name:captureFile.suggestedFilename(),mimeType:'application/json',buffer:Buffer.from(JSON.stringify(capture)),
        })
        await blocked.getByText('Added ✓ (3 in queue)').waitFor()
        await blocked.getByRole('button',{name:'Remove '+isolated+' from the queue'}).click()
        await blocked.locator('#queue li').filter({hasText:isolated}).waitFor({state:'detached'})
        await site.locator('#queue li').filter({hasText:isolated}).waitFor({state:'detached'})
        await blocked.close()
        const readable='https://example.org/public-post'
        await context.route(readable,route=>route.fulfill({
          contentType:'text/html',headers:{'access-control-allow-origin':'*'},
          body:'<article><p>This public article allows readers on another site.</p></article>'
        }))
        await site.fill('#links',readable)
        await site.click('#add')
        await site.locator('#queue li').filter({hasText:readable}).getByText('Ready').waitFor()
        await site.getByRole('button',{name:'Remove '+readable+' from the queue'}).click()
        const uncaptured=articleOrigin+'/uncaptured'
        await site.fill('#links',uncaptured)
        await site.getByRole('button',{name:'Download EPUB',exact:true}).click()
        await site.getByText('Add the marked pages or remove them before downloading.').waitFor()
        assert.equal(await site.locator('#links').inputValue(),'')
        assert.match(await site.locator('#queue li').last().innerText(),/Open to add/)
        assert.match(await site.locator('#checklist-help').innerText(),/Open each link.*Add to Dala.*extension/)
        await site.getByRole('button',{name:'Remove '+uncaptured+' from the queue'}).click()
        await site.locator('#checklist-help').waitFor({state:'hidden'})

        await site.getByRole('button',{name:'Edit links',exact:true}).click()
        const editor=site.getByRole('textbox',{name:'Queue links'})
        const originalLinks=await editor.inputValue()
        await editor.fill(originalLinks+'\n'+uncaptured)
        await site.getByRole('button',{name:'Save changes',exact:true}).click()
        await site.getByRole('checkbox',{name:'Select '+uncaptured}).check()
        assert.equal(await site.locator('#select-all').evaluate(input=>input.indeterminate),true)
        await site.getByRole('button',{name:'Delete selected',exact:true}).click()
        await site.locator('#checklist-help').waitFor({state:'hidden'})
        await site.getByRole('checkbox',{name:'Select all',exact:true}).check()
        assert.equal(await site.locator('#queue input:checked').count(),2)
        await site.getByRole('checkbox',{name:'Select all',exact:true}).uncheck()

        const hn='https://news.ycombinator.com/item?id=42'
        const linked=articleOrigin+'/linked-news-article'
        await context.route('https://hn.algolia.com/api/v1/items/42',route=>route.fulfill({
          headers:{'access-control-allow-origin':'*'},
          json:{title:'Pasted Hacker News story',url:linked,children:[{author:'reader',text:'Discussion included in the EPUB.'}]},
        }))
        await context.route(linked,route=>route.request().isNavigationRequest()?route.continue():route.abort())
        await site.fill('#links',hn)
        await site.fill('#title','Streams & rivers')
        const downloaded=site.waitForEvent('download')
        await site.click('#download')
        const zip=await JSZip.loadAsync(await readFile(await (await downloaded).path()))
        const hnRow=site.locator('#queue li').filter({hasText:hn})
        assert.match(await hnRow.innerText(),/Article missing: Open it · Tap the bookmarklet here to add this article/)
        assert.equal(await hnRow.getByRole('link',{name:'Open it'}).getAttribute('href'),linked)
        assert.equal(await site.locator('#links').inputValue(),'')
        assert.equal(await zip.file('mimetype').async('text'),'application/epub+zip')
        const chapters=(await Promise.all(zip.file(/\.xhtml$/).map(entry=>entry.async('text')))).join('')
        assert.match(chapters,/marker/i)
        assert.match(chapters,/<img[^>]*alt="Fallback illustration"/)
        assert.match(chapters,/Discussion included in the EPUB/)
        assert.ok(zip.file('img0.png'))
        await page.goto(linked)
        await run()
        await hnRow.getByText('Article ✓').waitFor()
        await site.fill('#title','Linked test')
        const repaired=site.waitForEvent('download')
        await site.click('#download')
        const joined=await JSZip.loadAsync(await readFile(await (await repaired).path()))
        assert.match(await joined.file('c2.xhtml').async('text'),/Read the marker twice/)
        assert.match(await joined.file('c2-discussion-1.xhtml').async('text'),/Discussion included/)
        assert.equal(joined.file('c3.xhtml'),null)
        await site.locator('#books li').filter({hasText:'Linked test'}).getByRole('button',{name:'Remove'}).click()
        await site.locator('#books li').filter({hasText:'Linked test'}).waitFor({state:'detached'})
        await site.reload()
        await site.getByRole('button',{name:'Clear queue',exact:true}).click()
        await site.locator('#queue li').first().waitFor({state:'detached'})
        await site.reload()
        await site.getByText('Streams & rivers',{exact:true}).waitFor()
        assert.equal(await site.locator('#queue li').count(),0)
        await site.getByText('Read',{exact:true}).click()
        await site.frameLocator('iframe').locator('body').getByText(/stream markers/i).first().waitFor({state:'attached'})
        const reader=site.frameLocator('iframe')
        await reader.locator('html[data-plain]').waitFor()
        assert.equal(await reader.locator('#breaks').isVisible(),false)
        assert.equal(await reader.locator('[data-layout]:visible').count(),0)
        assert.doesNotMatch(await reader.locator('.titlepage').innerText(),/\bUND\b/i)
        assert.ok(await reader.locator('html').getAttribute('data-book-id'))
        assert.equal(await reader.locator('.titlepage a[href="'+linked+'"]').getAttribute('target'),'_blank')
        await reader.getByRole('button',{name:'Text settings'}).click()
        await reader.locator('#textset').waitFor()
        await reader.getByRole('button',{name:'Text settings'}).click()
        const saved=site.waitForEvent('download')
        await reader.getByRole('button',{name:'Save EPUB',exact:true}).click()
        assert.equal((await saved).suggestedFilename(),'Streams & rivers.epub')
        await reader.getByRole('link',{name:'HN Comments',exact:true}).last().click()
        await reader.getByRole('button',{name:'Close reader'}).click()
        await site.locator('dialog').waitFor({state:'hidden'})
        const exported=site.waitForEvent('download')
        await site.click('#export')
        const library=await (await exported).path()
        await site.locator('#books button').last().click()
        await site.waitForSelector('#books li',{state:'detached'})
        await site.setInputFiles('#file',library)
        await site.waitForSelector('#books li')
        await site.locator('#settings > summary').click()
        await site.uncheck('#persist')
        await page.goto(articleOrigin+'/transient-one')
        const transient=context.waitForEvent('page')
        await run()
        const receiver=await transient
        await receiver.getByText('Added ✓ (1 in queue)',{exact:true}).waitFor()
        // A second article in another origin must find the same named receiver.
        await page.goto('http://localhost:'+articlePort+'/transient-two')
        await run()
        try {
          await receiver.getByText('Added ✓ (2 in queue)',{exact:true}).waitFor()
        } catch (error) {
          const pages=await Promise.all(context.pages().map(async tab=>({
            url:tab.url(),
            state:await tab.evaluate(()=>({name:window.name,status:document.querySelector('#status')?.textContent})),
          })))
          console.error('Open pages after second handoff',pages)
          throw error
        }
        const duplicate=context.pages().find(tab=>![page,site,receiver].includes(tab))
        if(duplicate) await duplicate.waitForEvent('close')
        assert.equal(context.pages().length,3)
        await context.close()
        console.log(engine.name(),width,'passed')
      }
    } catch(e){console.error(engine.name(),e);process.exitCode=1}
    finally{await browser?.close()}
  }
}finally{server.close();articles.close()}
