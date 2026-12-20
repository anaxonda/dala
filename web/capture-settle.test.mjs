import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const origin = 'http://dala-capture.test'
const {outputFiles: [capture]} = await build({
  entryPoints: [fileURLToPath(new URL('capture.ts', import.meta.url))],
  bundle: true, target: 'es2022', write: false,
})
const article = `<!doctype html>
<title>Lazy article</title>
<style>html {scroll-behavior: smooth} body {width: 1200px}</style>
<article><h1>Lazy article</h1>
<p id="intro">An article is loading.</p>
<div class="topic-post"><article id="post_1"><div class="cooked">Initial question</div></article></div>
<div style="height: 1350px"></div><div id="lazy">Loading more text.</div>
<div style="height: 900px"></div></article>
<script>
window.scrollTo({left: 50, top: 100, behavior: 'instant'});
const lazy = document.querySelector('#lazy');
const observer = new IntersectionObserver(entries => {
  if (!entries.some(entry => entry.isIntersecting)) return;
  observer.disconnect();
  document.querySelector('.topic-post').innerHTML='<article id="post_2"><div class="cooked">Later reply</div></article>';
  history.replaceState({}, '', '/article/2');
  fetch('/lazy').then(response => response.text()).then(text => {
    lazy.innerHTML = text;
  });
});
observer.observe(lazy);
</script>`
const receiver = `<!doctype html><script>
const id = new URLSearchParams(location.search).get('receive');
addEventListener('message', event => {
  if (event.source !== opener || event.data.id !== id || !event.data.page) return;
  window.captured = event.data.page;
  opener.postMessage({received: id}, location.origin);
});
opener.postMessage({ready: id}, location.origin);
</script>`
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32"/></svg>'

test('bookmarklet settles once, restores scrolling, and respects touch handoff', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium', headless: true,
  })
  try {
    for (const touch of [false, true]) {
      const context = await browser.newContext({hasTouch: touch, viewport: {width: 800, height: 600}})
      context.setDefaultTimeout(8000)
      try {
        await context.route(origin + '/**', async route => {
          switch (new URL(route.request().url()).pathname) {
            case '/article':
              return route.fulfill({contentType: 'text/html', body: article})
            case '/capture.js':
              return route.fulfill({contentType: 'text/javascript', body: capture.text})
            case '/index.html':
              return route.fulfill({contentType: 'text/html', body: receiver})
            case '/lazy':
              await new Promise(resolve => setTimeout(resolve, 200))
              return route.fulfill({contentType: 'text/html',
                body: '<p>Scroll-loaded paragraph.</p><img src="/illustration.svg" alt="Lazy illustration">'})
            case '/illustration.svg':
              return route.fulfill({contentType: 'image/svg+xml', body: image})
            default:
              return route.abort()
          }
        })
        const page = await context.newPage()
        await page.goto(origin + '/article')
        await page.evaluate(touch => {
          if (touch) Object.defineProperty(navigator, 'userActivation', {value: {isActive: false}})
          // A busy publisher page should hit the cap even if mutations continue.
          if (touch) setInterval(() => {
            document.querySelector('h1').firstChild.data = 'Lazy article ' + performance.now()
          }, 70)
          setTimeout(() => {
            document.querySelector('#intro').textContent = 'Initial content has settled.'
          }, 150)
          const script = document.createElement('script')
          script.src = '/capture.js'
          document.head.append(script)
        }, touch)
        const popup = context.waitForEvent('page')
        if (touch) {
          const open = page.getByRole('button', {name: 'Open Dala to add this page'})
          await open.waitFor({timeout: 4500})
          assert.equal(context.pages().length, 1)
          await open.click()
        }
        const target = await popup
        await target.waitForFunction(() => Boolean(window.captured))
        const payload = await target.evaluate(() => window.captured)
        assert.equal(payload.url, origin + '/article')
        assert.match(payload.html, /Initial question[\s\S]*Later reply/)
        assert.equal(payload.html.match(/Later reply/g).length, 1)
        assert.match(payload.html, /Initial content has settled\./)
        assert.match(payload.html, /Scroll-loaded paragraph\./)
        assert.match(payload.images[origin + '/illustration.svg'], /^data:image\/svg\+xml;base64,/)
        assert.deepEqual(await page.evaluate(() => [window.scrollX, window.scrollY]), [50, 100])
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
  }
})
