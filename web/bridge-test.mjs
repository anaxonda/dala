import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const directory = new URL('./build/site/lib/', import.meta.url)
const bundle = await import(new URL('dala.js', directory).href)
assert.equal(bundle.extensionPresent(), false)
assert.equal(await bundle.extensionInfo(), null)
const testUrl='https://anaxonda.github.io/dala/lib/bookmarklet-test.html'
const testHtml=await readFile(new URL('bookmarklet-test.html',directory),'utf8')
const assets = {
  '/assets/nested/lib/dala.js': await readFile(new URL('dala.js', directory)),
  '/assets/nested/lib/capture.js': await readFile(new URL('capture.js', directory)),
}
const shellPath = '/custom/reading/queue'
const shell = `<!doctype html><title>Reading shell</title><script type="module">
  import { bookmarklet, receive, afterForward, extensionPresent, extensionInfo, capture } from '/assets/nested/lib/dala.js';
  window.afterForward = afterForward;
  window.captureBookmark = bookmarklet(location.href);
  window.detectExtension = extensionPresent;
  window.extensionInfo = extensionInfo;
  window.captureLink = capture;
  window.stopReceiving = receive(page => { window.received = page }, error => { window.receiveError = error.message });
</script>`
const article = '<!doctype html><html data-dala="1"><title>Publisher</title><meta name="comment_count" content="4"><article>Example cross-origin capture.</article></html>'

function serve(handler) {
  const server = createServer(handler)
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const shellServer = await serve((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname
  if (assets[pathname]) {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(assets[pathname])
  } else if (pathname === shellPath) {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(shell)
  } else {
    response.writeHead(404).end()
  }
})
const publisher = await serve((request, response) => {
  const headers = { 'Content-Type': 'text/html' }
  if (request.url === '/csp') headers['Content-Security-Policy'] = "script-src 'none'"
  response.writeHead(200, headers).end(article)
})
const shellOrigin = `http://127.0.0.1:${shellServer.address().port}`
const publisherOrigin = `http://127.0.0.1:${publisher.address().port}`
const shellUrl = `${shellOrigin}${shellPath}?mode=read&channel=early%20access#library`
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', headless: true })
  const context = await browser.newContext()
  context.setDefaultTimeout(10000)
  await context.route('**/*', route => {
    if(route.request().url()===testUrl) return route.fulfill({contentType:'text/html',body:testHtml})
    const origin = new URL(route.request().url()).origin
    return [shellOrigin, publisherOrigin].includes(origin) ? route.continue() : route.abort()
  })
  const shellPage = await context.newPage()
  await shellPage.goto(shellUrl)
  await shellPage.waitForFunction(() => window.captureBookmark)
  assert.equal(await shellPage.evaluate(() => window.detectExtension()), false)
  assert.equal(await shellPage.evaluate(() => {
    document.documentElement.dataset.dala = '1'
    return window.detectExtension()
  }), true)
  assert.equal(await shellPage.evaluate(()=>window.extensionInfo(25)),null)
  const info=await shellPage.evaluate(async()=>{
    delete document.documentElement.dataset.dala
    document.documentElement.dataset.dalaExtension='1.2.3'
    if (!window.detectExtension()) throw Error('Missing marker')
    addEventListener('message',function ping(e){
      if (e.data?.type !== 'dala:ping') return
      removeEventListener('message',ping)
      postMessage({type:'dala:pong',version:'bad',capabilities:[1]},location.origin)
      postMessage({type:'dala:pong',version:'1.2.3',capabilities:['capture','cookies','tabs']},location.origin)
    })
    return window.extensionInfo()
  })
  assert.deepEqual(info,{version:'1.2.3',capabilities:['capture','cookies','tabs']})
  assert.equal(await shellPage.evaluate(async url=>{
    try{await window.captureLink(url+'?test#demo',{fetcher:async()=>new Response('<title>Read</title>')})}
    catch(e){return e.code}
  },testUrl),'cors')
  const code = await shellPage.evaluate(() => window.captureBookmark)
  assert.equal(await shellPage.evaluate(()=>window.afterForward()),'close')
  for (const path of ['/article', '/csp',testUrl]) {
    if(path==='/csp') await shellPage.evaluate(()=>window.afterForward('keep'))
    const publisherPage = await context.newPage()
    const url=path===testUrl?testUrl:publisherOrigin + path
    await publisherPage.goto(url)
    await publisherPage.evaluate(() => {
      addEventListener('message', event => {
        if (event.data?.type === 'dala:add') window.extensionWasCalled = true
      })
    })
    await shellPage.evaluate(()=>{window.received=undefined})
    const newTab = context.waitForEvent('page')
    // Run the bookmark as browser chrome would, including on CSP pages.
    await publisherPage.evaluate(decodeURIComponent(code.slice('javascript:'.length)))
    const receiver = await newTab
    await receiver.waitForURL(url => url.searchParams.has('__dala_receive'))
    const receiverURL = new URL(receiver.url())
    assert.equal(receiverURL.origin, shellOrigin)
    assert.equal(receiverURL.pathname, shellPath)
    assert.equal(receiverURL.searchParams.get('mode'), 'read')
    assert.equal(receiverURL.searchParams.get('channel'), 'early access')
    assert.match(receiverURL.search, /^\?mode=read&channel=early%20access&__dala_receive=/)
    assert.equal(receiverURL.hash, '#library')
    await shellPage.waitForFunction(() => window.received || window.receiveError)
    assert.equal(await shellPage.evaluate(() => window.receiveError), undefined)
    const capture = await shellPage.evaluate(() => window.received)
    assert.equal(capture.url, url)
    assert.equal(capture.via, 'bookmarklet')
    if(path===testUrl){
      assert.equal(capture.title,'Bookmarklet test page')
      assert.match(capture.html,/Use your bookmarklet/)
      await receiver.close()
      await publisherPage.close()
      continue
    }
    assert.equal(capture.title, 'Publisher')
    assert.equal(capture.comments, 4)
    assert.match(capture.html, /Example cross-origin capture/)
    assert.equal(capture.responses === undefined, path === '/csp')
    assert.equal(await publisherPage.evaluate(() => window.extensionWasCalled), undefined)
    await receiver.getByText('Added to your open list ✓').waitFor()
    if(path==='/article') {
      if(!receiver.isClosed()) await receiver.waitForEvent('close')
    } else {
      await receiver.waitForTimeout(1400)
      assert.equal(receiver.isClosed(),false)
      await receiver.close()
    }
    assert.equal(shellPage.isClosed(),false)
    await publisherPage.close()
  }
  await shellPage.evaluate(()=>window.afterForward('close'))
  await shellPage.close()
  const publisherPage=await context.newPage()
  await publisherPage.goto(publisherOrigin+'/article')
  const receiverPromise=context.waitForEvent('page')
  await publisherPage.evaluate(decodeURIComponent(code.slice('javascript:'.length)))
  const only=await receiverPromise
  await only.waitForFunction(()=>window.received)
  await only.waitForTimeout(1400)
  assert.equal(only.isClosed(),false)
} finally {
  await browser?.close()
  shellServer.close()
  publisher.close()
}
