import { build } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { readerHtml } from './vendor/bitextual.js'

const dir = 'build/site'
await mkdir(dir,{recursive:true})
await build({entryPoints:['app.ts','capture.ts','relay-page.ts'], bundle:true, external:['./relay-config.js'], outdir:dir, target:'es2022', minify:true})
await build({entryPoints:['relay-config.ts'], format:'esm', outdir:dir, target:'es2022', minify:true})
await copyFile('relay.html',dir+'/relay.html')
await copyFile('style.css',dir+'/style.css')
for (const file of ['bitextual.js','bitextual.js.LEGAL.txt']) await copyFile('vendor/'+file,dir+'/'+file)

// The extension cannot run inline scripts. Generate the upstream script from
// a tiny book and package it locally. The current pin does not export its CSP
// hashes, so derive the website's script hash from the same source.
const epub = new JSZip()
epub.file('mimetype','application/epub+zip')
epub.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>')
epub.file('book.opf','<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Reader build</dc:title><dc:language>en</dc:language></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>')
epub.file('chapter.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><p>A short book.</p></body></html>')
const reader = await readerHtml(await epub.generateAsync({type:'uint8array'}),{resizeImage:false})
const scripts = [...reader.matchAll(/<script>([\s\S]*?)<\/script>/g)]
if (scripts.length !== 1 || !scripts[0][1].trim()) throw Error('Expected one Bitextual reader script')
const [,readerScript] = scripts[0]
const hash = createHash('sha256').update(readerScript).digest('base64')
const index = await readFile('index.html','utf8')
await writeFile(dir+'/index.html',index.replace("script-src 'self'","script-src 'self' 'sha256-"+hash+"'"))
await writeFile(dir+'/reader.js',readerScript)

// Keep both the parser and the engine inside factories. A shell can inspect
// describe() and install the bookmark without initializing a DOM or ZIP library.
const lib = dir + '/lib'
await mkdir(lib,{recursive:true})
await copyFile(dir+'/capture.js',lib+'/capture.js')
// PDF.js's legacy build covers typed arrays and Map, but both realms
// still need Promise.withResolvers before the module initializes.
const promiseFallback = `
if (typeof Promise.withResolvers !== 'function') {
  Object.defineProperty(Promise, 'withResolvers', {
    configurable: true, writable: true,
    value: function withResolvers() {
      let resolve, reject
      const promise = new this((res, rej) => { resolve = res; reject = rej })
      return {promise, resolve, reject}
    }
  })
}
`
for(const file of ['pdf.min.mjs','pdf.worker.min.mjs']){
  const source = await readFile('node_modules/pdfjs-dist/legacy/build/'+file,'utf8')
  await writeFile(lib+'/'+file,promiseFallback+source)
}
await copyFile('node_modules/pdfjs-dist/LICENSE',lib+'/pdfjs-LICENSE.txt')
await copyFile('bookmarklet-test.html',lib+'/bookmarklet-test.html')
async function factory(entry:string, name:string) {
  const result = await build({entryPoints:[entry], bundle:true, format:'iife', globalName:name,
    target:'es2022', write:false, minify:true})
  return result.outputFiles[0].text
}
// Bind Paged.js to the sandboxed print frame's DOM from the parent. The
// frame needs no script permission and captured markup cannot run scripts.
const pagination = await factory('node_modules/pagedjs/dist/paged.esm.js', 'Paged')
await writeFile(dir+'/print-pagination.js', `
export function createPreviewer(frame) {
  const {document} = frame;
  const requestAnimationFrame = frame.requestAnimationFrame.bind(frame);
  const window = {
    location: frame.location,
    CSS: frame.CSS,
    getComputedStyle: frame.getComputedStyle.bind(frame),
    requestAnimationFrame,
    ...(frame.requestIdleCallback && {requestIdleCallback: frame.requestIdleCallback.bind(frame)})
  };
  ${pagination}
  return new Paged.Previewer();
}
`)
const {execFileSync} = await import('node:child_process')
const version = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const footer = `
export const version = ${JSON.stringify(version)};
export function describe() {
  return {version, functions:{
    bookmarklet:["siteUrl"], receive:["onPage","onError","appName"], afterForward:["choice"], extensionPresent:[], extensionInfo:["timeoutMs"],
    extensionCapture:["url","signal","onStatus"], validateRelayConfig:["config"],
    fromPdf:["bytes","url","name","signal","onProgress"], capture:["url","fetcher","signal","onProgress"], relay:["url","turnstileSiteKey","onSource","onError","consented","appName","addHint"], linkedStatus:["page","captures"],
    makeEpub:["captures","title","comments","hnLookup","archive","summary","images","grayscale",
      "thumbnails","dates","forum","translation","fetcher","signal","onProgress"],
    printCss:["pageSize"], printHtml:["epub","pageSize","stylesheetUrl","onProgress","signal"]
  }, comments:["all","none","only"], images:["full","balanced","compact","none"],
  pageSizes:["letter","a4","ereader"]};
}
function workerDom() {
  ${await factory('worker-dom.ts','DalaParser')}
  return DalaParser.createWorkerDom();
}
function init(runtime) {
  const dalaPdfBase = import.meta.url;
  const {window,document,DOMParser,XMLSerializer} = runtime;
  ${await factory('library.ts','DalaEngine')}
  return DalaEngine;
}
let instance;
function engine() { return instance ??= init(globalThis.document ? globalThis : workerDom()); }
export const relay = (...args)=>engine().relay(...args);
export const extensionFetcher = (...args)=>engine().extensionFetcher(...args);
export const fromPdf = (...args)=>engine().fromPdf(...args);
export const capture = (...args)=>engine().capture(...args);
export const linkedStatus = (...args)=>engine().linkedStatus(...args);
export const makeEpub = (...args)=>engine().makeEpub(...args);
export const printCss = (...args)=>engine().printCss(...args);
export const printHtml = (...args)=>engine().printHtml(...args);
`
await build({entryPoints:['bridge.ts'], bundle:true, format:'esm', outfile:lib+'/dala.js',
  target:'es2022', minify:true, footer:{js:footer}})
