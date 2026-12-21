import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, firefox } from 'playwright'

const shell = 'https://shell.example/queue'
const hn = 'https://news.ycombinator.com/item?id=50945257'
const reddit = 'https://www.reddit.com/r/books/comments/abc/title/'
const article = 'https://dcaulfield.com/test-article'
const assets = new Map()
for (const file of ['dala.js','capture.js']) {
  assets.set('https://shell.example/'+file,await readFile(new URL('./build/site/lib/'+file,import.meta.url)))
}
const shellHtml = `<!doctype html><body><script type="module">
  import {bookmarklet,receive,linkedStatus} from '/dala.js'
  const pages=[]
  receive(page=>{
    pages.push(page)
    const status=linkedStatus(pages[0],pages)
    document.body.textContent=[status?.label,status?.hint].join(' ')
  })
  window.code=bookmarklet('https://shell.example/queue')
</script>`
for (const engine of [chromium,firefox]) {
  const browser = await engine.launch(engine===chromium ? {executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true} : {headless:true})
  try {
    for (const [url,blocked] of [[hn,false],[hn,true],[reddit,false]]) {
      const context=await browser.newContext()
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
      if (blocked) await source.evaluate(address=>{
        const original=window.open
        window.open=(...args)=>{
          if(args[0]!==address) return original(...args)
          window.open=original
          return null
        }
      },article)
      await source.evaluate(code)
      if (blocked) {
        const button=source.getByRole('button',{name:'Article missing: Open it'})
        await button.waitFor()
        assert.ok(!context.pages().some(p=>p.url()===article))
        await button.click()
      }
      await queue.getByText('Article missing: Open it Tap the bookmarklet here to add this article').waitFor()
      const story=context.pages().find(p=>p.url()===article)
      assert.ok(story,'missing article tab')
      assert.equal(await story.evaluate(()=>window.opener===null),true)
      await story.evaluate(code)
      await queue.getByText('Article ✓').waitFor()
      await context.close()
      console.log(engine.name(),url===hn?'HN':'Reddit',blocked?'button':'automatic','passed')
    }
  } finally { await browser.close() }
}
