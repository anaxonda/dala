import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {chromium,firefox} from 'playwright'

const shell='https://shell.example/tools/'
const origin='https://publisher.example/'
const files=new Map()
for(const name of ['dala.js','capture.js']) files.set(shell+name,await readFile(new URL('build/site/lib/'+name,import.meta.url)))
const article=`<!doctype html><meta name="viewport" content="width=device-width"><title>A mobile article</title>
<style>*{all:unset!important} #wall{display:block!important;position:fixed!important;inset:0!important;z-index:2147483647!important;background:purple!important}</style>
<body><article>On the phone<img src="/a.png"><img src="/b.png"></article><div id="wall"></div>`
for(const engine of [chromium,firefox]) test(engine.name()+' publisher progress at 390px',async()=>{
  const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:process.env.CHROMIUM||'/usr/bin/chromium'}:{})})
  try{
    const context=await browser.newContext({viewport:{width:390,height:780}})
    context.setDefaultTimeout(13000)
    await context.route('**/*',async route=>{
      const url=route.request().url()
      if(files.has(url)) return route.fulfill({contentType:'text/javascript',body:files.get(url)})
      if(url.startsWith(shell)) return route.fulfill({contentType:'text/html',body:`<body><script type=module>
        import {receive,bookmarklet,afterForward} from './dala.js'
        window.code=bookmarklet('${shell}')
        window.afterForward=afterForward
        receive(async page=>{
          window.got=page
          await new Promise(resolve=>setTimeout(resolve,200))
          if(page.url.endsWith('reject')) throw Error('storage full')
        },()=>{},{appName:'My list'})
      </script>`})
      if(url.endsWith('.png')) return route.fulfill({contentType:'image/png',body:Buffer.from([137,80,78,71])})
      if(url.startsWith(origin)||url.startsWith('https://news.ycombinator.com/item')) return route.fulfill({
        contentType:'text/html',body:article+(url.includes('/item')?'<div class="titleline"><a href="https://story.example/">Read</a></div>':''),
        headers:(url.includes('inline')||url.endsWith('timeout'))?{'content-security-policy':"script-src 'none'; connect-src 'self'"}:{}
      })
      return route.abort()
    })
    const queue=await context.newPage()
    await queue.goto(shell)
    await queue.waitForFunction(()=>window.code)
    const code=decodeURIComponent((await queue.evaluate(()=>window.code)).slice(11))
    const page=await context.newPage()
    // Observe the test page's closed tree at creation. Production exposes no test hooks.
    await page.addInitScript(()=>{
      const attach=Element.prototype.attachShadow
      window.historyLog=[]
      Element.prototype.attachShadow=function(options){
        const root=attach.call(this,options)
        if(this.hasAttribute('data-dala-toast')){
          window.toast=root
          new MutationObserver(rows=>{
            for(const r of rows) for(const node of r.addedNodes)
              if(node.nodeType===3) window.historyLog.push(node.textContent)
          }).observe(root,{subtree:true,childList:true})
        }
        return root
      }
    })
    for(const mode of ['hosted','inline','reject','blocked','timeout','story','visible-hosted','visible-inline']){
      const staysVisible=mode.startsWith('visible-')
      const dark=mode==='inline'
      await page.emulateMedia({colorScheme:dark?'dark':'light'})
      await page.goto(mode==='story'?'https://news.ycombinator.com/item?id=1&inline':origin+mode)
      await queue.evaluate(staysVisible=>{
        window.got=null
        window.afterForward(staysVisible?'keep':'close')
      },staysVisible)
      await page.evaluate(mode=>{
        // Headless engines differ on whether opening the receiver hides the
        // publisher. Model the publisher staying visible in these cases.
        if(mode.startsWith('visible-')) Object.defineProperty(document,'hidden',{value:false})
        if(mode==='blocked') window.open=()=>null
        if(mode==='timeout'){
          window.open=()=>({closed:false,location:{replace(){}},postMessage(){}})
          const timer=window.setTimeout
          window.setTimeout=(fn,ms,...args)=>timer(fn,ms===60000?300:ms,...args)
        }
        if(mode==='story'){
          const open=window.open
          window.open=(url,...args)=>url==='https://story.example/'?{}:open(url,...args)
        }
      },mode)
      const receiverOpened=staysVisible && context.waitForEvent('page')
      await page.evaluate(code)
      const inspect=()=>page.evaluate(()=>{
        const {host}=window.toast
        const rect=host.getBoundingClientRect()
        return {closed:host.shadowRoot===null,top:document.elementFromPoint(rect.x+20,rect.y+15)===host,
          fits:rect.x>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight && rect.top>innerHeight*.55,
          color:getComputedStyle(host).backgroundColor,log:window.historyLog,
          message:window.toast.querySelector('span').textContent,
          dismiss:!!window.toast.querySelector('button[aria-label="Dismiss"]')}
      })
      const expected=({blocked:'Pop-up blocked',reject:'This page blocked reading',timeout:'Timed out',story:'Added the thread.'})[mode]||'Added ✓'
      await page.waitForFunction(expected=>window.toast?.querySelector('span')?.textContent.startsWith(expected),expected)
      const state=await inspect()
      assert.ok(state.closed && state.top && state.fits,JSON.stringify(state))
      assert.equal(state.log[0],'Reading this page…')
      if(staysVisible || ['hosted','inline'].includes(mode)){
        assert.ok(state.log.includes('Collecting pictures… 1/2') && state.log.includes('Collecting pictures… 2/2'),JSON.stringify(state))
        assert.ok(state.log.includes('Sending to My list…'),JSON.stringify(state))
        assert.equal(state.message,'Added ✓ A mobile article')
        assert.doesNotMatch(await queue.evaluate(()=>window.got.html),/data-dala-toast|Reading this page/)
        if(dark) assert.notEqual(state.color,'rgb(255, 255, 255)')
      }else if(mode!=='story') assert.ok(state.dismiss)
      if(staysVisible){
        const receiver=await receiverOpened
        const action=await page.evaluate(()=>{
          const link=window.toast.querySelector('a')
          if(!link) return null
          const {x,y,width,height}=link.getBoundingClientRect()
          window.addEventListener('click',event=>{window.listClickPrevented=event.defaultPrevented},{once:true})
          return {text:link.textContent,href:link.href,x:x+width/2,y:y+height/2}
        })
        assert.equal(action?.text,'Open list')
        assert.equal(action.href,shell)
        if(mode==='visible-hosted'){
          const tabs=context.pages().length
          await page.mouse.click(action.x,action.y)
          assert.equal(await page.evaluate(()=>window.listClickPrevented),true)
          assert.equal(context.pages().length,tabs)
          assert.ok(!receiver.isClosed())
          await receiver.close()
        }else{
          await receiver.close()
          const [list]=await Promise.all([context.waitForEvent('page'),page.mouse.click(action.x,action.y)])
          await list.waitForURL(shell)
          assert.equal(await list.evaluate(()=>window.opener),null)
          await list.close()
        }
      }else if(mode==='hosted') await page.locator('[data-dala-toast]').waitFor({state:'detached',timeout:7000})
      else if(mode==='inline') await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide')))
      else await page.locator('[data-dala-toast]').click()
      assert.equal(await page.locator('[data-dala-toast]').count(),0)
      console.log(engine.name(),mode,state.message,state.color)
    }
  }finally{await browser.close()}
})
