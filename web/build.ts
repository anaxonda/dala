import { build } from 'esbuild'
import { mkdir, copyFile, writeFile } from 'node:fs/promises'
import { READER_SCRIPT } from './vendor/reader-assets.ts'

const dir = 'build/site'
await mkdir(dir,{recursive:true})
await build({entryPoints:['app.ts','capture.ts'], bundle:true, outdir:dir, target:'es2022', minify:true})
for (const file of ['index.html','style.css']) await copyFile(file,dir+'/'+file)
await writeFile(dir+'/reader.js', READER_SCRIPT)

// Keep both the parser and the engine inside factories. A shell can inspect
// describe() and install the bookmark without initializing a DOM or ZIP library.
const lib = dir + '/lib'
await mkdir(lib,{recursive:true})
await copyFile(dir+'/capture.js',lib+'/capture.js')
await copyFile('bookmarklet-test.html',lib+'/bookmarklet-test.html')
async function factory(entry:string, name:string) {
  const result = await build({entryPoints:[entry], bundle:true, format:'iife', globalName:name,
    target:'es2022', write:false, minify:true})
  return result.outputFiles[0].text
}
const {execFileSync} = await import('node:child_process')
const version = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const footer = `
export const version = ${JSON.stringify(version)};
export function describe() {
  return {version, functions:{
    bookmarklet:["siteUrl"], receive:["onPage","onError"], extensionPresent:[], extensionInfo:["timeoutMs"],
    capture:["url","fetcher","signal","onProgress"],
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
  const {window,document,DOMParser,XMLSerializer} = runtime;
  ${await factory('library.ts','DalaEngine')}
  return DalaEngine;
}
let instance;
function engine() { return instance ??= init(globalThis.document ? globalThis : workerDom()); }
export const capture = (...args)=>engine().capture(...args);
export const makeEpub = (...args)=>engine().makeEpub(...args);
export const printCss = (...args)=>engine().printCss(...args);
export const printHtml = (...args)=>engine().printHtml(...args);
`
await build({entryPoints:['bridge.ts'], bundle:true, format:'esm', outfile:lib+'/dala.js',
  target:'es2022', minify:true, footer:{js:footer}})
