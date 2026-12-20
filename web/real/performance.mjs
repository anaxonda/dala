// Offline microbenchmark. Run from web/ on the before and after revisions.
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles} = await build({
  stdin: {contents: `
    import {prepareMedia} from './media.ts'
    import {makeBook} from './epub.ts'
    Object.assign(window,{prepareMedia,makeBook})
  `, resolveDir:process.cwd()},
  write:false,bundle:true,target:'es2022'
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const page = await browser.newPage({viewport:{width:390,height:820}})
  await page.route('**/*', route=>route.fulfill({contentType:'text/html',body:'<article></article>'}))
  await page.goto('https://benchmark.test/')
  await page.addScriptTag({content:outputFiles[0].text})
  console.log(await page.evaluate(async ()=>{
    const url=location.href
    const root=document.documentElement
    document.querySelector('article').innerHTML='<p><strong>One</strong> <span>sentence</span>.</p>'.repeat(4000)
    // Synthetic JPEG payloads exercise base64 decoding and ZIP assembly, not image decoding.
    const images={}, html=[]
    const payload=btoa('\xff\xd8\xff'+'x'.repeat(512*1024-3))
    for(let i=0;i<12;i++){
      const src=url+i+'.jpg'
      html.push('<img src="'+src+'">')
      images[src]='data:image/jpeg;base64,'+payload
    }
    const chapter={page:{url,images},article:{url,title:'Photos',html:html.join('')}}
    async function median(task){
      const times=[]
      for(let n=0;n<7;n++){
        const start=performance.now()
        await task()
        times.push(performance.now()-start)
      }
      return Math.round(times.sort((a,b)=>a-b)[3]*10)/10
    }
    return {
      captureMs:await median(()=>window.prepareMedia(root.cloneNode(true),url,root)),
      savedHtmlMs:await median(()=>window.prepareMedia(root.cloneNode(true),url)),
      epubMs:await median(async ()=>{
        const book=await window.makeBook('Photos',[chapter])
        if(book.missing || book.bytes.byteLength<6*1024*1024) throw Error('Missing assets')
      })
    }
  }))
} finally {
  await browser.close()
}
