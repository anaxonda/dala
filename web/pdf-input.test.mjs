import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import JSZip from 'jszip'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'

function fixture(text){
  const stream=text?'BT /F1 12 Tf 50 600 Td (A clear\x14 example of selectable text for a browser reader.) Tj ET':''
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /Annot /Subtype /Link /Rect [49 595 330 615] /A << /S /URI /URI (https://example.org/link) >> >>',
    '<< /Title (Reader example) /Author (Dala test) >>',
  ]
  let pdf='%PDF-1.4\n'
  let xref='xref\n0 8\n0000000000 65535 f \n'
  objects.forEach((body,i)=>{
    xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n'
    pdf+=(i+1)+' 0 obj\n'+body+'\nendobj\n'
  })
  return Buffer.from(pdf+xref+'trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n')
}

function removeModernPdfApis(){
  delete Uint8Array.prototype.toHex
  delete Uint8Array.fromHex
  delete Uint8Array.prototype.toBase64
  delete Uint8Array.fromBase64
  delete Promise.withResolvers
  delete Map.prototype.getOrInsert
  delete Map.prototype.getOrInsertComputed
}

test('Dropped, pasted and handed-off PDFs use a local parser and worker without newer browser APIs',async()=>{
  const workerSource=await readFile('build/site/lib/pdf.worker.min.mjs','utf8')
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',headless:true})
  try {
    const page=await browser.newPage()
    await page.addInitScript(removeModernPdfApis)
    const workers=[]
    page.on('worker',w=>workers.push(w.url()))
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.hostname!=='example.org') return route.abort()
      if(url.pathname==='/paper.pdf') return route.fulfill({contentType:'application/pdf',body:fixture(true)})
      if(url.pathname==='/lib/pdf.worker.min.mjs') return route.fulfill({
        contentType:'text/javascript',
        // PDF.js imports this module on the page if worker setup fails.
        body:`if (typeof document !== 'undefined') throw new Error('PDF worker ran on the page');
(${removeModernPdfApis})();
${workerSource}`,
      })
      return route.fulfill({path:'build/site'+(url.pathname==='/'?'/index.html':url.pathname)})
    })
    await page.goto('https://example.org/')
    const result=await page.evaluate(async([pdf,blank])=>{
      const dala=await import('./lib/dala.js')
      const data=new Uint8Array(pdf)
      const capture=await dala.fromPdf(data,{name:'Test.pdf'})
      if(!data.byteLength) throw Error('Detached input')
      const {epub}=await dala.makeEpub([capture])
      const direct=await dala.capture(location.origin+'/paper.pdf')
      const handed=await dala.makeEpub([{url:direct.url,pdfUrl:true,via:'bookmarklet'}])
      if(!handed.epub.length || !direct.pdf) throw Error('Failed URL capture')
      const error=await dala.fromPdf(new Uint8Array(blank)).catch(e=>e.message)
      return {error,epub:Array.from(epub)}
    },[[...fixture(true)],[...fixture(false)]])
    assert.equal(result.error,'This PDF has no text layer.')
    assert.ok(workers.includes('https://example.org/lib/pdf.worker.min.mjs'))
    const zip=await JSZip.loadAsync(result.epub)
    const body=await zip.file(/c0\.xhtml$/)[0].async('string')
    assert.match(body,/selectable text/)
    assert.doesNotMatch(body,/\x14/)
    assert.match(body,/https:\/\/example.org\/link/)
    assert.doesNotMatch(body,/local\.invalid/)
    await page.setInputFiles('#file',{name:'Test.pdf',mimeType:'application/pdf',buffer:fixture(true)})
    await page.waitForFunction(()=>document.querySelector('#queue').textContent.includes('Reader example'),null,{timeout:6000})
  } finally {await browser.close()}
})

test('Built Chromium extension converts a PDF tab hand-off into a readable download',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pdf-job-'))
  const extension=resolve('build/extension-chromium')
  let context
  try{
    context=await chromium.launchPersistentContext(dir,{
      executablePath:process.env.CHROMIUM || '/usr/bin/chromium',headless:true,
      args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--proxy-server=http://127.0.0.1:9'],
    })
    const url='https://example.org/doc.pdf'
    await context.route('**/*',route=>{
      if(route.request().url().startsWith('chrome-extension:')) return route.continue()
      if(route.request().url()===url) return route.fulfill({contentType:'application/pdf',body:fixture(true)})
      return route.abort()
    })
    const service=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:10000})
    await service.evaluate(url=>chrome.storage.local.set({
      dalaEngine:'browser','dalaCapture:pdf-test':[{url,via:'extension',pdfUrl:true}]
    }),url)
    const tab=await context.newPage()
    const download=tab.waitForEvent('download',{timeout:20000})
    await tab.goto(new URL('app/index.html?capture=dalaCapture:pdf-test&download=1',service.url()).href)
    const book=await download.catch(async e=>{throw Error(e.message+' '+await tab.locator('#status').textContent())})
    const zip=await JSZip.loadAsync(await readFile(await book.path()))
    assert.match(await zip.file(/c0\.xhtml$/)[0].async('string'),/selectable text/)
  }finally{
    await context?.close()
    await rm(dir,{force:true,recursive:true})
  }
})
