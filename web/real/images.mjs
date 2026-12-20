import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { JSDOM } from 'jsdom'
import JSZip from 'jszip'
import { chromium } from 'playwright'

const build = process.env.DALA_IMAGES_BUILD || fileURLToPath(new URL('../build/', import.meta.url))
const scratch = process.env.DALA_IMAGES_SCRATCH || '/tmp/dala-browser-scratch/images'
const port = Number(process.env.DALA_IMAGES_PORT || 8820)
const origin = 'http://127.0.0.1:' + port
const curl = promisify(execFile)
const cases = [
  {
    id: 'guardian',
    url: 'https://www.theguardian.com/environment/gallery/2023/sep/15/the-week-in-wildlife-in-pictures',
    hosts: ['i.guim.co.uk'],
    source: 'main',
    features: { lazy: 'img[loading=lazy]', pictures: 'picture:has(source[srcset])', captions: 'figcaption' },
  },
  {
    id: 'chart',
    url: 'https://datatodisplay.com/blog/interactive-data-visualisation/integrating-interactive-chart-responsive-web-page/index.html',
    source: 'article',
    features: { chart: 'svg#ep' },
  },
  {
    id: 'carousel',
    url: 'https://wordpress.com/blog/2012/07/12/around-the-carousel-again/',
    hosts: ['en.blog.wordpress.com', 'i0.wp.com', 'i1.wp.com', 'i2.wp.com'],
    source: 'article',
    features: { carousel: '[data-carousel-extra] img', srcset: 'img[srcset]' },
  },
  {
    id: 'pudding',
    url: 'https://pudding.cool/2018/02/stand-up/',
    source: 'main',
    features: { dataSrc: 'img[data-src]:not([src])', dots: '#story .dot' },
    css: '#story .dot',
  },
  {
    id: 'longreads',
    url: 'https://longreads.com/2025/07/10/attention-ritual-art-observation/',
    hosts: ['i0.wp.com'],
    source: 'article',
    features: { gallery: '.wp-block-gallery img' },
  },
]
const selected = cases.filter(test => process.argv.length === 2 || process.argv.includes(test.id))
assert.ok(selected.length, 'Pass a known case ID or omit arguments to run all cases.')
const requestCache = new Map()
const pending = new Map()
await mkdir(scratch, { recursive: true })
const cachedFiles = (await readdir(scratch)).filter(name => /^[a-f0-9]{64}\.json$/.test(name))
let cacheBytes = (await Promise.all(cachedFiles.map(name => stat(join(scratch, name)))))
  .reduce((total, file) => total + file.size, 0)
const run = await mkdtemp(join(scratch, 'run-'))
await cp(join(build, 'extension-chromium'), join(run, 'extension'), { recursive: true })
await cp(join(build, 'site'), join(run, 'site'), { recursive: true })

async function download(url) {
  const file = join(scratch, createHash('sha256').update(url).digest('hex') + '.json')
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    return { ...saved, body: Buffer.from(saved.body, 'base64') }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (process.env.DALA_IMAGES_OFFLINE) return
  const { stdout } = await curl('curl', [
    '-sS', '--compressed', '--max-time', '10', '--max-filesize', '2500000',
    '--include', '--user-agent', 'Mozilla/5.0', url,
  ], { encoding: 'buffer', maxBuffer: 3_000_000 })
  const boundary = stdout.indexOf('\r\n\r\n')
  if (boundary < 0) return
  const lines = stdout.subarray(0, boundary).toString().split('\r\n')
  const status = Number(lines.shift().split(' ')[1])
  const headers = {}
  for (const line of lines) {
    const divider = line.indexOf(':')
    const name = line.slice(0, divider).toLowerCase()
    if (['content-type', 'access-control-allow-origin', 'access-control-allow-credentials',
      'cross-origin-resource-policy', 'location'].includes(name)) headers[name] = line.slice(divider + 1).trim()
  }
  const body = stdout.subarray(boundary + 4)
  const saved = JSON.stringify({ status, headers, body: body.toString('base64') })
  if (cacheBytes + saved.length <= 32_000_000) {
    cacheBytes += saved.length
    await writeFile(file, saved)
  }
  return { status, headers, body }
}

function responseFor(url) {
  if (!requestCache.has(url)) {
    const { hostname } = new URL(url)
    const next = (pending.get(hostname) ?? Promise.resolve()).then(() => download(url)).catch(() => undefined)
    requestCache.set(url, next)
    pending.set(hostname, next)
  }
  return requestCache.get(url)
}

const local = createServer(async (request, response) => {
  const path = new URL(request.url, origin).pathname
  const types = { 'index.html': 'text/html', 'app.js': 'text/javascript', 'capture.js': 'text/javascript', 'reader.js': 'text/javascript', 'style.css': 'text/css' }
  const file = path.slice(1)
  if (!Object.hasOwn(types, file)) {
    response.writeHead(404).end()
    return
  }
  response.setHeader('Content-Type', types[file])
  response.end(await readFile(join(run, 'site', file)))
})

async function exercise(test, mode) {
  const extension = join(run, 'extension')
  const context = await chromium.launchPersistentContext(join(run, 'profile'), {
    executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium',
    headless: true,
    viewport: { width: 1280, height: 820 },
    serviceWorkers: 'block',
    args: ['--disk-cache-size=1048576', '--media-cache-size=1048576',
      ...(mode === 'extension' ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] : [])],
  })
  try {
    let omittedPath
    const allowed = new Set([new URL(test.url).hostname, ...(test.hosts ?? [])])
    await context.route('http{,s}://**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (url.pathname === omittedPath) return route.abort()
      if (!allowed.has(url.hostname) || request.method() !== 'GET') return route.abort()
      if (request.url() === test.url) {
        const seed = await readFile(join(scratch, test.id + '.html')).catch(() => undefined)
        if (seed) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seed })
      }
      if (!['document', 'image', 'stylesheet', 'fetch'].includes(request.resourceType())) return route.abort()
      const result = await responseFor(request.url())
      return result ? route.fulfill(result) : route.abort()
    })
    const site = await context.newPage()
    await site.goto(origin + '/index.html')
    const code = await site.locator('#bookmark[href]').getAttribute('href')
    const page = context.pages()[0]
    if (process.env.DALA_IMAGES_DEBUG) {
      page.on('pageerror', error => console.error(test.id, mode, 'publisher page error:', error.message))
    }
    page.on('dialog', async dialog => {
      console.error(test.id, mode, 'dialog:', dialog.message())
      await dialog.dismiss()
    })
    const result = await page.goto(test.url, { waitUntil: 'domcontentloaded' })
    assert.equal(result.status(), 200, 'Publisher document status')
    const source = await page.locator(test.source).first().evaluate((article, features) =>
      Object.fromEntries(Object.entries(features).map(([name, selector]) => [name, article.querySelectorAll(selector).length])),
    test.features)
    assert.ok(Object.values(source).every(Boolean), 'All expected source patterns must be present')
    let backgroundUrl
    if (test.css) {
      const background = await page.locator(test.css).first().evaluate(node => getComputedStyle(node).backgroundImage)
      const matched = background.match(/^url\("(https?:\/\/[^"]+)"\)$/)
      assert.ok(matched, 'Expected a stylesheet image on the rendered article')
      backgroundUrl = matched[1]
    }
    if (test.id === 'guardian' && process.env.DALA_IMAGES_OMIT) {
      omittedPath = await page.locator('main img[loading=lazy]').first().evaluate(img => new URL(img.src).pathname)
    }
    if (mode === 'extension') await page.waitForFunction(() => document.documentElement.dataset.dala === '1')
    else assert.equal(await page.locator('html').getAttribute('data-dala'), null)
    await page.bringToFront()
    const opened = context.waitForEvent('page', { timeout: 90_000 })
    if (mode === 'bookmarklet') {
      const prompt = page.getByRole('button', { name: 'Open Dala to add this page', exact: true })
      prompt.click({ timeout: 85_000 }).catch(() => {})
    }
    await page.evaluate(bookmark => { location.href = bookmark }, code)
    const receiver = await opened
    const status = receiver.locator('#status')
    await status.getByText(/Added ✓/).waitFor({ timeout: 90_000 })
    const add = await status.innerText().catch(() => 'receiver closed')
    const app = mode === 'extension' ? receiver : site
    await app.locator('#queue li').first().waitFor()
    const queue = await app.locator('#queue').innerText()
    const downloading = app.waitForEvent('download', { timeout: 90_000 })
    await app.locator('#download').click()
    const zip = await JSZip.loadAsync(await readFile(await (await downloading).path()))
    assert.equal(await zip.file('mimetype').async('string'), 'application/epub+zip')
    const chapter = new JSDOM(await zip.file('c0.xhtml').async('string'), { contentType: 'application/xhtml+xml' }).window.document
    const refs = [...chapter.querySelectorAll('img')].map(img => img.getAttribute('src'))
    for (const ref of refs) assert.ok(zip.file(ref), 'Image must be packaged in the EPUB: ' + ref)
    await app.locator('#status').getByText(/EPUB ready/).waitFor()
    const book = await app.locator('#status').innerText()
    const finalQueue = await app.locator('#queue').innerText()
    const bookOmissions = [...chapter.querySelectorAll('p')].map(node => node.textContent.trim())
      .filter(text => /images? (?:(?:was |were )?left out|could not|omitted)/i.test(text))
    const imageAlts = [...chapter.querySelectorAll('img')].map(img => img.getAttribute('alt'))
    const capturedDataSrc = test.features.dataSrc ? await page.locator(test.features.dataSrc).evaluateAll(
      images => images.map(img => img.alt)
    ) : []
    const backgroundBody = backgroundUrl ? (await responseFor(backgroundUrl))?.body : undefined
    const cssSaved = backgroundBody ? (await Promise.all([...new Set(refs)].map(async ref =>
      backgroundBody.equals(await zip.file(ref).async('nodebuffer'))
    ))).some(Boolean) : undefined
    const captions = chapter.querySelectorAll('figcaption').length
    if (test.id === 'guardian') {
      assert.equal(refs.length, source.pictures - Number(Boolean(omittedPath)))
      assert.equal(captions, source.captions)
    }
    const gallery = test.id === 'carousel' ? chapter.querySelectorAll('.gallery img').length
      : test.id === 'longreads' ? chapter.querySelectorAll('.wp-block-gallery img').length : undefined
    if (gallery !== undefined) assert.equal(gallery, source.carousel ?? source.gallery)
    const svgAssets = refs.filter(ref => ref.endsWith('.svg'))
    if (test.id === 'chart') {
      assert.equal(refs.length, source.chart, 'Only the chart is packaged as an image')
      const chartAssets = await Promise.all(svgAssets.map(ref => zip.file(ref).async('string')))
      assert.ok(chartAssets.some(svg => svg.includes('epUSALeft_1_1_text')), 'Inline chart labels survived')
    }
    const dataSrcSaved = capturedDataSrc.filter(alt => imageAlts.includes(alt)).length
    if (capturedDataSrc.length) assert.equal(dataSrcSaved, source.dataSrc)
    if (test.css) assert.equal(cssSaved, true, 'Stylesheet background was packaged')
    if (omittedPath) {
      assert.match(finalQueue, /1 image left out/)
      assert.match(book, /1 image left out/)
      assert.match(bookOmissions.join(' '), /1 image was left out/)
    }
    console.log(JSON.stringify({
      id: test.id, mode, source,
      refs: refs.length, assets: new Set(refs).size,
      svgAssets: new Set(svgAssets).size, captions, gallery,
      add, queue, finalQueue, book,
      dataSrcSaved: capturedDataSrc.length ? dataSrcSaved : undefined,
      cssSaved, bookOmissions,
    }))
  } finally {
    await context.close()
    await rm(join(run, 'profile'), { recursive: true, force: true })
  }
}

try {
  await new Promise((resolve, reject) => {
    local.once('error', reject)
    local.listen(port, '127.0.0.1', resolve)
  })
  for (const test of selected) {
    for (const mode of ['extension', 'bookmarklet']) {
      try { await exercise(test, mode) }
      catch (error) {
        console.error(test.id, mode, error.message)
        process.exitCode = 1
      }
    }
  }
} finally {
  local.close()
  await rm(run, { recursive: true, force: true })
}
