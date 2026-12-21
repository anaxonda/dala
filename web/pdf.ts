import type {Capture} from './types.ts'
import {pdfChapters, pdfDocumentTitle, type PdfMetadata} from './pdf-chapters.ts'
import type {PdfPage} from './pdf-layout.ts'
import type {PdfLink} from './pdf-links.ts'

// The module factory injects the pinned bundle URL. The app ships its own lib/.
declare const dalaPdfBase:string
interface ImportOptions {
  url?:string
  name?:string
  signal?:AbortSignal
  onProgress?:(done:number,total:number,message:string)=>void
}
const failure=(message:string)=>Object.assign(Error(message),{code:'pdf'})
// Encoded mathematical glyphs can arrive as XML-forbidden control codes.
const clean=(text:string)=>text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu,'')
const maxBytes=50_000_000
export const isPdf=(response:Response)=>/^application\/pdf\b/i.test(response.headers.get('content-type')||'')
export async function readPdf(response:Response, options:ImportOptions){
  if(!response.ok || !response.body) throw failure('Could not download the PDF.')
  if(Number(response.headers.get('content-length'))>maxBytes){
    await response.body.cancel()
    throw failure('Choose a PDF up to 50 MB.')
  }
  const reader=response.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  for(;;){
    const {value,done}=await reader.read()
    if(done) break
    size+=value.length
    if(size>maxBytes){await reader.cancel(); throw failure('Choose a PDF smaller than 50 MB.')}
    chunks.push(value)
  }
  const data=new Uint8Array(size)
  let pos=0
  for(const chunk of chunks){data.set(chunk,pos);pos+=chunk.length}
  chunks.length=0
  return parsePdf(data,options)
}

export async function fromPdf(bytes:ArrayBuffer|Uint8Array, options:ImportOptions={}):Promise<Capture>{
  const {signal}=options
  signal?.throwIfAborted()
  if(!bytes.byteLength || bytes.byteLength>maxBytes) throw failure('Choose a PDF up to 50 MB.')
  const data=bytes instanceof Uint8Array?new Uint8Array(bytes):new Uint8Array(bytes.slice(0))
  return parsePdf(data,options)
}

async function parsePdf(data:Uint8Array, options:ImportOptions):Promise<Capture>{
  const {signal}=options
  signal?.throwIfAborted()
  if(!new TextDecoder().decode(data.subarray(0,1024)).includes('%PDF-')) throw failure('This is not a PDF file.')
  const local=!options.url
  const address=new URL(options.url || 'https://local.invalid/'+crypto.randomUUID()+'/'+encodeURIComponent(options.name || 'Document.pdf'))
  if(!/^https?:$/.test(address.protocol) || address.username || address.password) throw failure('Use a public PDF address.')
  const base=typeof dalaPdfBase==='string'?dalaPdfBase:new URL('lib/',location.href).href
  const pdf=await import(new URL('pdf.min.mjs',base).href)
  signal?.throwIfAborted()
  pdf.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href
  const task=pdf.getDocument({data,disableFontFace:true,disableWorkerRendering:true,useWasm:false,
    isEvalSupported:false,useWorkerFetch:false,enableXfa:false,fontExtraProperties:true,verbosity:0})
  const abort=()=>{void task.destroy()}
  signal?.addEventListener('abort',abort,{once:true})
  try{
    const doc=await task.promise
    if(doc.numPages>1000) throw failure('Choose a PDF with at most 1,000 pages.')
    const info=(await doc.getMetadata().catch(()=>null))?.info
    const meta:PdfMetadata={url:address.href,outline:[],
      title:typeof info?.Title==='string'?clean(info.Title):undefined,author:typeof info?.Author==='string'?clean(info.Author):undefined}
    const pages:PdfPage[]=[], links:PdfLink[][]=[]
    const views:any[]=[]
    const destinations=new Map<string,Promise<any>>()
    let chars=0
    async function resolve(dest:any){
      try{
        if(typeof dest==='string'){
          if(!destinations.has(dest)) destinations.set(dest,doc.getDestination(dest))
          dest=await destinations.get(dest)
        }
        if(!Array.isArray(dest)) return
        const page=Number.isInteger(dest[0])?dest[0]:await doc.getPageIndex(dest[0])
        if(!(page>=0 && page<doc.numPages)) return
        const kind=dest[1]?.name
        const top=kind==='XYZ'?dest[3]:kind==='FitR'?dest[5]:kind==='FitH'||kind==='FitBH'?dest[2]:undefined
        const view=views[page] ??= (await doc.getPage(page+1)).getViewport({scale:1})
        const y=!view.rotation && Number.isFinite(top)?view.convertToViewportPoint(0,top)[1]:undefined
        return {page,y}
      }catch{return}
    }
    async function outline(items:any[],level:number){
      if(level>12) return
      for(const item of items){
        if(meta.outline.length>=2000) break
        const dest=await resolve(item.dest)
        if(dest && item.title) meta.outline.push({...dest,level,title:clean(item.title)})
        if(item.items?.length) await outline(item.items,level+1)
      }
    }
    await outline(await doc.getOutline().catch(()=>null) || [],1)
    for(let i=0;i<doc.numPages;i++){
      signal?.throwIfAborted()
      const page=await doc.getPage(i+1)
      const view=views[i] ??= page.getViewport({scale:1})
      const {items,styles}=await page.getTextContent()
      const row:PdfPage={width:view.width,height:view.height,runs:[]}
      for(const item of items){
        const text=clean(item.str || "")
        if(!text.trim()) continue
        chars+=item.str.length
        if(chars>8_000_000) throw failure('This PDF has too much text for one book.')
        const tx=pdf.Util.transform(view.transform,item.transform)
        const size=Math.hypot(tx[2],tx[3]) || item.height
        const x0=tx[4], y1=tx[5]+size*.18
        const loaded=page.commonObjs.has(item.fontName)?page.commonObjs.get(item.fontName):undefined
        const font=loaded?.name || styles[item.fontName]?.fontFamily || item.fontName
        row.runs.push({text,x0,x1:x0+item.width*view.scale,y0:y1-size,y1,size,font,
          bold:!!loaded?.bold || /bold|black|semibold/i.test(font)})
      }
      pages.push(row)
      const annotations:PdfLink[]=[]
      for(const a of await page.getAnnotations().catch(()=>[])){
        if(a.subtype!=='Link' || !a.rect) continue
        const dest=a.url && /^(https?:|mailto:)/i.test(a.url)?{url:a.url}:await resolve(a.dest)
        if(!dest) continue
        const [x,y]=view.convertToViewportPoint(a.rect[0],a.rect[1])
        const [u,v]=view.convertToViewportPoint(a.rect[2],a.rect[3])
        annotations.push({...dest,x0:Math.min(x,u),x1:Math.max(x,u),y0:Math.min(y,v),y1:Math.max(y,v)})
      }
      links.push(annotations)
      page.cleanup()
      options.onProgress?.(i+1,doc.numPages,'Reading PDF page '+(i+1))
    }
    if(!chars) throw failure('This PDF has no text layer.')
    const title=pdfDocumentTitle(meta)
    const chapters=pdfChapters(pages,links,meta)
    if(local) for(const chapter of chapters){
      chapter.html=chapter.html.replace(/<p><a href="https:\/\/local\.invalid\/[^"]*">Original PDF<\/a><\/p>/,'')
      delete chapter.siteName
    }
    return {url:meta.url,title,pdf:chapters,via:'paste'}
  }catch(error){
    signal?.throwIfAborted()
    if((error as any)?.code==='pdf') throw error
    throw failure((error as Error).name==='PasswordException'?'This PDF needs a password.':'Could not read this PDF.')
  }finally{
    signal?.removeEventListener('abort',abort)
    await task.destroy()
  }
}
