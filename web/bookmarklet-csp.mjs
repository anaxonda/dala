import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {chromium, firefox, webkit} from 'playwright'

async function listen(handler) {
  const server=createServer(handler)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  return {server,origin:'http://127.0.0.1:'+server.address().port}
}

let captureRequests=0, collected=0
const site=await listen(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname
  if(path==='/capture.js') captureRequests++
  if(!/^\/(index\.html|app\.js|capture\.js|style\.css|reader\.js)$/.test(path)) return res.writeHead(404).end()
  res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html')
  res.end(await readFile(new URL('./build/site'+path,import.meta.url)))
})
const article=await listen((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname
  if(path==='/continuation') collected++
  if(path==='/picture.png') return res.writeHead(200,{'Content-Type':'image/png'}).end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64'))
  if(path==='/api/v1/posts/golden-post') return res.end(JSON.stringify({
    id:42,title:'CSP article',body_html:'<p>This rendered article is ready to read.</p>',
    publishedBylines:[{name:'An author',email:'private@example.org'}], viewer:{email:'private@example.org'}
  }))
  if(path==='/api/v1/posts/42/comments') return res.end(JSON.stringify({
    comments:[{name:'A reader',body:'This is a comment.',email:'private@example.org'}],has_more:false
  }))
  const script=['/allowed','/p/golden-post','/forum'].includes(path)?"'unsafe-inline' "+site.origin:"'unsafe-inline' 'self'"
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src "+script+"; connect-src 'self'")
  res.setHeader('Content-Type','text/html')
  res.end('<!doctype html><title>CSP article</title><main><article><h1>CSP article</h1>'+
    (path==='/p/golden-post'?'<meta name="substack:post_id" content="42">':'')+
    '<p>This rendered article can be handed off even when fetching additional resources is unavailable.</p>'+
    (path==='/continuation'?'':'<a rel="next" href="/continuation">Next</a>')+
    (path.startsWith('/blocked')?'<img src="/picture.png"><img src="/non-image">':'')+
    '<input value="private text"><textarea>private notes</textarea>'+
    '<script type="application/json">{"private":"embedded"}</script></article></main>'+
    (path==='/forum'?'<noscript data-path="/forum"><div class="crawler-post"><div class="post" itemprop="text">A server-rendered forum reply.</div></div></noscript>':'')+
    '<noscript><p>Tracking fallback placeholder</p></noscript>')
})

try {
  for(const engine of [chromium,firefox,webkit]){
    if(process.argv.length>2 && !process.argv.includes(engine.name())) continue
    const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM||'/usr/bin/chromium'}:{})
    try {
      const context=await browser.newContext()
      context.setDefaultTimeout(12000)
      await context.addInitScript(()=>{
        if(!location.search.includes('receive=')) return
        addEventListener('message',e=>{
          if(e.data?.page) localStorage.setItem('test-capture',JSON.stringify(e.data.page))
        })
      })
      const install=await context.newPage()
      await install.goto(site.origin+'/index.html')
      await install.waitForSelector('#bookmark[href]')
      const code=await install.locator('#bookmark').getAttribute('href')
      const publishedCode=code.replace(site.origin,'https://anaxonda.github.io/dala')
      const size=Buffer.byteLength(publishedCode)
      console.log(engine.name(),'published bookmarklet bytes',size)

      const page=await context.newPage()
      await page.goto(article.origin+'/blocked')
      await page.setContent('<title>Just a moment...</title><p>Verifying you are human</p>')
      const beforeCheck=context.pages().length
      await page.evaluate(decodeURIComponent(code.slice('javascript:'.length)))
      assert.equal(await page.locator('[data-dala-check]').getAttribute('data-dala-check'),'Open the page, wait for the check to finish, then add it again.')
      assert.equal(context.pages().length,beforeCheck)
      for(const path of ['/allowed','/blocked','/blocked-popup']){
        const before={captureRequests,collected}
        await page.goto(article.origin+path)
        if(path==='/blocked-popup'){
          await page.evaluate(()=>{
            const openTab=window.open
            let blocked=true
            window.open=(...args)=>{
              if(blocked){blocked=false;return null}
              return openTab(...args)
            }
          })
        }
        const opened=context.waitForEvent('page')
        await page.evaluate(value=>{location.href=value},code)
        if(path==='/blocked-popup') await page.getByRole('button',{name:'Add to Dala'}).click()
        const receiver=await opened
        await receiver.waitForEvent('close')
        const payload=await install.evaluate(()=>JSON.parse(localStorage.getItem('test-capture')))
        assert.equal(payload.url,article.origin+path)
        assert.match(payload.html,/This rendered article/)
        assert.doesNotMatch(payload.html,/private text|private notes|embedded/)
        if(path.startsWith('/blocked')){
          assert.deepEqual(Object.keys(payload.images),[article.origin+'/picture.png'])
          assert.match(payload.images[article.origin+'/picture.png'],/^data:image\/png;base64,/)
        }
        assert.equal(captureRequests-before.captureRequests,Number(path==='/allowed'))
        assert.equal(collected-before.collected,Number(path==='/allowed'))
        assert.equal(Object.hasOwn(payload.responses||{},article.origin+'/continuation'),path==='/allowed')
      }

      await page.goto(article.origin+'/p/golden-post')
      const postOpened=context.waitForEvent('page')
      await page.evaluate(value=>{location.href=value},code)
      await (await postOpened).waitForEvent('close')
      const post=await install.evaluate(()=>JSON.parse(localStorage.getItem('test-capture')))
      assert.match(post.responses[article.origin+'/api/v1/posts/golden-post'],/An author/)
      assert.match(post.responses[article.origin+'/api/v1/posts/42/comments?limit=50&offset=0&sort=new'],/This is a comment/)
      assert.doesNotMatch(JSON.stringify(post.responses),/private@example\.org/)

      await page.goto(article.origin+'/forum')
      const forumOpened=context.waitForEvent('page')
      await page.evaluate(value=>{location.href=value},code)
      await (await forumOpened).waitForEvent('close')
      const forum=await install.evaluate(()=>JSON.parse(localStorage.getItem('test-capture')))
      assert.match(forum.html,/<div class="post" itemprop="text">A server-rendered forum reply\.<\/div>/)
      assert.doesNotMatch(forum.html,/<noscript|Tracking fallback placeholder/)

      // Deployed full-size bookmarks send the image count outside the page.
      await page.goto(article.origin+'/blocked')
      const legacyOpened=context.waitForEvent('page')
      await page.evaluate(site=>{
        const id='legacy-test'
        const receiver=open(site+'/index.html?receive='+id,'dala')
        addEventListener('message',function ready(e){
          if(e.origin===site && e.source===receiver && e.data?.ready===id){
            removeEventListener('message',ready)
            receiver.postMessage({id,page:{url:location.href,html:document.documentElement.outerHTML},missing:3},site)
          }
        })
      },site.origin)
      await (await legacyOpened).waitForEvent('close')
      await install.reload()
      await install.getByText(/3 images left out/).waitFor()

      await page.goto(article.origin+'/blocked')
      const before=captureRequests
      await page.evaluate(()=>{
        document.documentElement.dataset.dala='1'
        const schedule=window.setTimeout, cancel=window.clearTimeout
        let timeout
        window.setTimeout=(cb,delay,...args)=>{
          const id=schedule(cb,delay,...args)
          if(delay===10000) timeout=id
          return id
        }
        window.clearTimeout=id=>{
          if(timeout!==undefined && timeout===id) document.body.dataset.acknowledged='true'
          return cancel(id)
        }
        addEventListener('message',e=>{
          if(e.data?.type!=='dala:add') return
          document.body.dataset.extension=e.data.type
          postMessage({type:'dala:added',id:e.data.id,ok:true},location.origin)
        })
      })
      await page.evaluate(value=>{location.href=value},code)
      await page.locator('body[data-extension="dala:add"][data-acknowledged="true"]').waitFor()
      assert.equal(captureRequests,before)
      assert.equal(context.pages().length,2)
      console.log(engine.name(),'site CSP, restrictive article CSP, popup retry, Substack, legacy handoff and extension acknowledgement passed')
    }finally{await browser.close()}
  }
}finally{site.server.close();article.server.close()}
