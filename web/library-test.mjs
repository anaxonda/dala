import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium, firefox } from 'playwright'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'

const fixture = new URL('../tests/fixtures/golden/generic/',import.meta.url)
const html = await readFile(new URL('page.html',fixture),'utf8')
const {url} = JSON.parse(await readFile(new URL('case.json',fixture)))
const image = (await readFile(new URL('marker.png',fixture))).toString('base64')
const path = '/tools/vendor/dala.js'
const source = await readFile(new URL('./build/site/lib/dala.js',import.meta.url))
const {printCss} = await import('./build/site/lib/dala.js')
for (const [size,rule] of [['a4','A4'], ['letter','letter'], ['ereader','90mm 120mm']]) {
  assert.ok(printCss(size).includes('@page { size:'+rule))
}
const server = createServer((req,res)=>{
  if(req.url===path) res.writeHead(200,{'content-type':'text/javascript'}).end(source)
  else if(req.url==='/print.css') res.writeHead(200,{'content-type':'text/css'}).end(printCss('a4'))
  else if(req.url==='/worker.js') res.writeHead(200,{'content-type':'text/javascript'}).end(
    'onmessage=async event=>{try{postMessage(await ('+exercise.toString()+')(event.data))}catch(e){postMessage({error:e.stack})}}')
  else res.writeHead(200,{'content-type':'text/html','content-security-policy':"style-src 'self'; style-src-attr 'none'"}).end('<!doctype html><title>Test shell</title>')
})

async function exercise({url,html,image,path}){
  const dala=await import(path)
  const progress=[]
  const options={onProgress:(n,total)=>progress.push([n,total]), fetcher:async()=>new Response(html)}
  const capture=await dala.capture(url,options)
  if(capture.via!=='paste') throw Error('Missing paste source')
  capture.images={'https://example.org/media/marker.png':'data:image/png;base64,'+image}
  const book=await dala.makeEpub([capture],{...options,title:'Stream & river'})
  if(!(book.epub instanceof Uint8Array)) throw Error('Expected Uint8Array')
  const print=await dala.printHtml(book.epub,'a4')
  const strict=await dala.printHtml(book.epub,'a4',{stylesheetUrl:new URL('/print.css',location.href).href})
  const hnUrl='https://news.ycombinator.com/item?id=123'
  const story=children=>dala.capture(hnUrl,{fetcher:async()=>Response.json({
    title:'A long essay',url:'http://example.org/blocked',children
  })})
  const hn=await story([{text:'First',children:[{text:'Nested'}]},{text:'Second'}])
  const empty=await story([])
  const partial=await dala.makeEpub([hn,{url:'https://example.org/unavailable'}],{
    fetcher:async()=>new Response(null,{status:404})
  })
  const offline={fetcher:async()=>new Response(null,{status:404})}
  const article={...capture,url:"https://example.org/blocked/?utm_source=hn#top",finalUrl:undefined}
  const other={url:"https://example.org/blocked?id=81",html:"<title>Separate story</title><article><p>Keep this unrelated story separate in the book.</p></article>"}
  const canonical={...capture,html:html.replace('<head>','<head><link rel="canonical" href="/blocked">')}
  const og={...capture,html:html.replace('<head>','<head><meta property="og:url" content="/blocked/">')}
  const reddit={url:"https://www.reddit.com/comments/x/test/",html:JSON.stringify([
    {data:{children:[{data:{title:"Reddit story",url:"https://example.org/blocked",preview_image:"https://example.org/card.jpg"}}]}},
    {data:{children:[{kind:"t1",data:{author:"reader",body:"First"}}]}}
  ])}
  const saved={...article,html:undefined,responses:{[article.url]:html}}
  const rendered={url:hnUrl,via:"bookmarklet",html:'<div class="titleline"><a href="https://example.org/blocked">A long essay</a></div><div class="comment-tree"><div class="comtr"><span class="commtext">First</span></div></div>'}
  const cases=[[rendered,article],[article,rendered],[hn,article],[article,hn],[hn,canonical],[og,hn],[saved,hn],[reddit,article],[hn,article,other]]
  const grouped=[]
  for(const pages of cases) {
    const group=await dala.makeEpub(pages,offline)
    if(group.omitted.length) throw Error(JSON.stringify(group.omitted))
    grouped.push(group.epub)
  }
  const redirected=await dala.makeEpub([hn,capture],{fetcher:async()=>{
    const response=new Response('<p>Redirect body</p>')
    return Object.defineProperties(response,{redirected:{value:true},url:{value:url}})
  }})
  if(redirected.omitted.length) throw Error('Lost article behind redirect')
  grouped.unshift(redirected.epub)
  const alone=await dala.makeEpub([hn],offline)
  const status=[dala.linkedStatus(hn,[hn,other]),dala.linkedStatus(hn,[canonical,hn])]
  const errors=[]
  for(const action of [
    ()=>dala.capture(url,{fetcher:async()=>{throw Error('unreachable')}}),
    ()=>dala.capture(url,{fetcher:async()=>new Response('',{status:429})}),
    ()=>dala.makeEpub([capture],{signal:AbortSignal.abort()}),
    ()=>dala.printHtml(book.epub,'letter',{stylesheetUrl:'javascript:foo'}),
  ]){
    try{await action()}catch(e){errors.push(e.code)}
  }
  const failed=await dala.makeEpub([{url,html}],{fetcher:async()=>new Response(null,{status:404})})
  return {grouped,status,alone:alone.omitted,version:dala.version, info:dala.describe(), errors, progress, print, strict,
    summaries:[capture.title,capture.comments??null,hn.title,hn.comments,empty.comments],
    labels:partial.omitted.map(item=>item.label),
    bytes:book.epub, omitted:book.omitted, failures:failed.omitted,
    leaked:typeof WorkerGlobalScope!=='undefined' && 'document' in globalThis}
}

let browser
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  browser=process.argv.includes('firefox') ? await firefox.launch({headless:true})
    : await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true})
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  const data={url,html,image,path}
  for(const worker of [false,true]){
    const result=worker?await page.evaluate(data=>new Promise((resolve,reject)=>{
      const w=new Worker('/worker.js',{type:'module'})
      w.onmessage=e=>{w.terminate();resolve(e.data)}
      w.onerror=e=>reject(Error(e.message))
      w.postMessage(data)
    }),data):await page.evaluate(exercise,data)
    assert.ifError(result.error)
    assert.equal(result.alone[0].what,'article')
    assert.match(result.alone[0].why,/article wasn’t added.*tap the bookmarklet/)
    assert.deepEqual(result.status.map(s=>s.ready),[false,true])
    for(const [index,bytes] of result.grouped.entries()) {
      const group=await JSZip.loadAsync(bytes)
      const article=await group.file('c0.xhtml').async('string')
      assert.match(article,/Read the marker twice/)
      assert.doesNotMatch(article,/couldn.t save|class="missing-article"/)
      assert.match(article,/<img /)
      assert.match(await group.file('c0-discussion-1.xhtml').async('string'),/First/)
      const opf=await group.file('book.opf').async('string')
      assert.ok(opf.indexOf('idref="c0"')<opf.indexOf('idref="c0-discussion-1"'))
      if(index===result.grouped.length-1) assert.match(await group.file('c1.xhtml').async('string'),/Keep this unrelated/)
      else {
        assert.equal(group.file('c1.xhtml'),null)
        assert.doesNotMatch(opf,/Reading list/)
      }
    }
    assert.equal(result.leaked,false)
    assert.equal(result.info.version,result.version)
    assert.match(result.version,/^[a-f0-9]{40}$/)
    assert.deepEqual(result.errors,['cors','rate-limit','cancelled','url'])
    assert.deepEqual(result.progress.at(-1),[2,2])
    assert.deepEqual(result.omitted,[])
    assert.equal(result.failures[0].what,'images')
    assert.equal(result.failures[0].label,'Pictures')
    assert.deepEqual(result.labels,['The linked article','A page'])
    assert.deepEqual(result.summaries,['How stream markers are read',null,'A long essay',3,0])
    assert.doesNotMatch(result.strict,/<style\b|\sstyle=|unsafe-inline/i)
    for(const mode of ['srcdoc','blob']){
      const styled=await page.evaluate(async({html,mode})=>{
        const frame=document.createElement('iframe')
        const loaded=new Promise(resolve=>{frame.onload=resolve})
        if(mode==='srcdoc') frame.srcdoc=html
        else frame.src=URL.createObjectURL(new Blob([html],{type:'text/html'}))
        document.body.append(frame)
        await loaded
        const font=frame.contentWindow.getComputedStyle(frame.contentDocument.body).fontFamily
        if(mode==='blob') URL.revokeObjectURL(frame.src)
        frame.remove()
        return font
      },{html:result.strict,mode})
      assert.match(styled,/Georgia/,mode)
    }
    assert.match(result.print,/size:A4/)
    assert.match(result.print,/Read the marker twice/)
    assert.match(result.print,/data:image\/jpeg;base64,/)
    const zip=await JSZip.loadAsync(result.bytes)
    assert.equal(await zip.file('mimetype').async('string'),'application/epub+zip')
    const chapter=await zip.file('c0.xhtml').async('string')
    assert.match(chapter,/Read the marker twice/)
    assert.match(chapter,/Watershed Desk/)
    for(const name of ['book.opf','c0.xhtml','nav.xhtml','toc.ncx']){
      new DOMParser({onError:(_,msg)=>{throw Error(msg)}}).parseFromString(await zip.file(name).async('string'),'application/xml')
    }
    console.log(worker?'worker':'page',result.version,result.bytes.length,'bytes')
  }
} finally { await browser?.close();server.close() }
