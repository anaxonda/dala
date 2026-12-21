import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, firefox, devices } from 'playwright'

const shell = 'https://shell.example/queue'
const hn = 'https://news.ycombinator.com/item?id=50945257'
const reddit = 'https://www.reddit.com/r/books/comments/abc/title/'
const article = 'https://dcaulfield.com/test-article'
const assets = new Map()
for (const file of ['dala.js','capture.js']) {
  assets.set('https://shell.example/'+file,await readFile(new URL('./build/site/lib/'+file,import.meta.url)))
}
const shellHtml = `<!doctype html><body><script type="module">
  import {bookmarklet,receive,linkedStatus,afterForward} from '/dala.js'
  window.preference=afterForward
  const pages=[]
  receive(page=>{
    pages.push(page)
    const status=linkedStatus(pages[0],pages)
    document.body.textContent=[status?.label,status?.hint].join(' ')
    return window.delayAck
  })
  window.code=bookmarklet('https://shell.example/queue')
</script>`
for (const [engine,mobile] of [[chromium,true],[chromium,false],[firefox,false]]) {
  const browser = await engine.launch(engine===chromium ? {ignoreDefaultArgs:mobile?['--disable-popup-blocking']:[],executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true} : {headless:true})
  try {
    for (const [url,mode] of (mobile ? [[hn,'reuse'],[hn,'keep'],[hn,'dismiss'],[reddit,'reuse']] :
      [[hn,'automatic'],[hn,'keep'],[reddit,'automatic']])) {
      const blocked=mode!=='automatic'
      const profile=devices['Pixel 7']
      const context=await browser.newContext(mobile?{...profile,userAgent:profile.userAgent.replace(/Chrome\/[\d.]+/,'Chrome/131.0.0.0')}:{})
      context.setDefaultTimeout(12000)
      await context.route('**/*', route=>{
        const address=route.request().url()
        const html=(body,headers={})=>route.fulfill({contentType:'text/html',body,headers})
        if (assets.has(address)) return route.fulfill({contentType:'text/javascript',body:assets.get(address)})
        if (address.startsWith(shell)) return html(shellHtml)
        if (address===hn) return html('<div class="titleline"><a href="'+article+'">The story</a></div>',
          {'Content-Security-Policy':"script-src 'none'"})
        if (address===reddit) return html('<shreddit-post post-title="The story" content-href="'+article+'"></shreddit-post>')
        if (address===article) return html('<article><p>Words from the linked article.</p></article>')
        return route.abort()
      })
      context.on("page",p=>p.on("pageerror",e=>console.error(e.message)))
      const queue=await context.newPage()
      await queue.goto(shell)
      await queue.waitForFunction(()=>window.code)
      const code=decodeURIComponent((await queue.evaluate(()=>window.code)).slice(11))
      const source=await context.newPage()
      await source.goto(url)
      // Let the user dismiss while the list is still saving the thread.
      if(mode==='dismiss') await queue.evaluate(()=>{
        window.delayAck=new Promise(resolve=>window.finishSave=resolve)
      })
      if(mode==='keep') await queue.evaluate(()=>window.preference('keep'))
      if (blocked && !mobile) await source.evaluate(address=>{
        const original=window.open
        window.open=(...args)=>{
          if(args[0]!==address) return original(...args)
          window.open=original
          return null
        }
      },article)
      const opened=context.waitForEvent('page')
      if(mobile) {
        // A real touch handler. Playwright normally disables the popup blocker.
        await source.evaluate(`(() => {
          const run=document.createElement('button')
          run.textContent='Capture'
          document.body.prepend(run)
          const native=window.open.bind(window)
          window.opens=[]
          window.open=(...args)=>{
            const active=navigator.userActivation.isActive
            const tab=native(...args)
            window.opens.push([active,!!tab])
            return tab
          }
          run.onclick=()=>{${code}}
        })()`)
        await source.getByText('Capture',{exact:true}).tap()
        const events=await source.evaluate(()=>window.opens)
        console.log('Touch activation and open results',events)
        assert.deepEqual(events,[[true,true],[false,false]])
      } else await source.evaluate(code)
      const receiver=await opened
      const panel=source.getByRole('region',{name:'Add the linked article'})
      if(blocked){
        await panel.waitFor()
        assert.match(await panel.innerText(),/The article is on dcaulfield.com.*1. Tap.*Open article.*2. Tap the bookmarklet there/s)
      }
      const prompt=queue.getByText('Open article The article is on dcaulfield.com. Tap Open article, then tap the bookmarklet there.')
      await prompt.waitFor()
      if(mode==='dismiss'){
        await panel.getByRole('button',{name:'Dismiss'}).tap()
        assert.equal(await panel.count(),0)
        await queue.evaluate(()=>window.finishSave())
        if(!receiver.isClosed()) await receiver.waitForEvent('close')
        assert.ok(!context.pages().some(p=>p.url()===article))
        await context.close()
        continue
      }
      let manual
      if(mode==='keep'){
        await source.waitForTimeout(1400)
        assert.ok(!context.pages().some(p=>p.url()===article))
        assert.ok(!receiver.isClosed())
        manual=context.waitForEvent('page')
        const button=panel.getByRole('button',{name:'Open article'})
        if(mobile) await button.tap()
        else await button.click()
      }
      const story=manual?await manual:mode==='reuse'?receiver:context.pages().find(p=>p.url()===article)
      await story?.waitForURL(article)
      if(blocked) await panel.waitFor({state:'detached'})
      assert.equal(context.pages().filter(p=>p.url()===article).length,1)
      assert.ok(story,'missing article tab')
      assert.equal(await story.evaluate(()=>window.opener===null),true)
      await story.evaluate(code)
      await queue.getByText('Article ✓').waitFor()
      await context.close()
      console.log(engine.name(),url===hn?'HN':'Reddit',mode,'passed')
    }
  } finally { await browser.close() }
}
