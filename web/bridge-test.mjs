import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const directory = new URL('./build/site/lib/', import.meta.url)
const bundle = await import(new URL('dala.js', directory).href)
assert.equal(bundle.extensionPresent(), false)
const assets = {
  '/assets/nested/lib/dala.js': await readFile(new URL('dala.js', directory)),
  '/assets/nested/lib/capture.js': await readFile(new URL('capture.js', directory)),
}
const shellPath = '/custom/reading/queue'
const shell = `<!doctype html><title>Reading shell</title><script type="module">
  import { bookmarklet, receive, extensionPresent } from '/assets/nested/lib/dala.js';
  window.captureBookmark = bookmarklet(location.href);
  window.detectExtension = extensionPresent;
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
  const code = await shellPage.evaluate(() => window.captureBookmark)
  for (const path of ['/article', '/csp']) {
    const publisherPage = await context.newPage()
    await publisherPage.goto(publisherOrigin + path)
    await publisherPage.evaluate(() => {
      addEventListener('message', event => {
        if (event.data?.type === 'dala:add') window.extensionWasCalled = true
      })
    })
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
    await receiver.waitForFunction(() => window.received || window.receiveError)
    assert.equal(await receiver.evaluate(() => window.receiveError), undefined)
    const capture = await receiver.evaluate(() => window.received)
    assert.equal(capture.url, publisherOrigin + path)
    assert.equal(capture.title, 'Publisher')
    assert.equal(capture.comments, 4)
    assert.match(capture.html, /Example cross-origin capture/)
    assert.equal(capture.responses === undefined, path === '/csp')
    assert.equal(await publisherPage.evaluate(() => window.extensionWasCalled), undefined)
    await receiver.close()
    await publisherPage.close()
  }
} finally {
  await browser?.close()
  shellServer.close()
  publisher.close()
}
