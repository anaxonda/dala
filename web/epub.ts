import JSZip from 'jszip'
import DOMPurify from 'dompurify'
import type { Article, Capture, Fetcher } from './types.ts'

const xml = (s: string) => s.replace(/[&<>"]/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]!))
const xhtml = (title: string, body: string) =>
  `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xml(title)}</title><style>img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`

async function imageData(src: string, page: Capture, fetcher?: Fetcher) {
  const data = page.images?.[src] ?? src
  if (/^data:image\/(jpeg|png|gif|webp);base64,/i.test(data)) {
    const [header, content] = data.split(',')
    return { type: header.slice(5,-7).toLowerCase(), bytes: Uint8Array.from(atob(content), c=>c.charCodeAt(0)) }
  }
  if (!fetcher || !/^https?:\/\//i.test(src)) return
  const res = await fetcher(src)
  const type = res.headers.get('content-type')?.split(';')[0].toLowerCase()
  if (res.ok && type && /^image\/(jpeg|png|gif|webp)$/.test(type))
    return { type, bytes: new Uint8Array(await res.arrayBuffer()) }
}

export async function makeBook(title: string, chapters: {article: Article, page: Capture}[], fetcher?: Fetcher, lang='und') {
  if (!chapters.length) throw Error('Choose a page first.')
  const zip = new JSZip()
  zip.file('mimetype','application/epub+zip',{compression:'STORE'})
  zip.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  let manifest = '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
  let spine = '', toc = '', missing = 0
  const assets = new Map<string,string>()
  for (const [i,{article,page}] of chapters.entries()) {
    const fragment = DOMPurify.sanitize(article.html, {
      RETURN_DOM_FRAGMENT:true,
      FORBID_TAGS:['svg','math','style','form','input','button','audio','video','source','track','link','meta','base'],
      ALLOWED_ATTR:['class','src','href','alt','title','id','colspan','rowspan','lang','dir'],
      ALLOW_DATA_ATTR:false,
    })
    if (!fragment) throw Error("Could not sanitize article")
    for (const a of fragment.querySelectorAll('a[href]')) {
      if (!/^(https?:|mailto:|#)/i.test(a.getAttribute('href')!)) a.removeAttribute('href')
    }
    for (const img of fragment.querySelectorAll('img')) {
      let path: string|undefined
      try {
        const raw = img.getAttribute('src')
        if (!raw) throw Error()
        const src = new URL(raw,page.url).href
        path = assets.get(src)
        if (!path) {
          const image = await imageData(src,page,fetcher)
          if (image?.bytes.length) {
            const id = 'img'+assets.size
            path = id+'.'+image.type.slice(6)
            zip.file(path,image.bytes)
            assets.set(src,path)
            manifest += `<item id="${id}" href="${path}" media-type="${image.type}"/>`
          }
        }
      } catch { /* Keep the caption when an image is unavailable. */ }
      if (path) img.setAttribute('src',path)
      else { missing++; img.replaceWith(img.alt) }
    }
    const id = 'c'+i
    const content = new XMLSerializer().serializeToString(fragment)
    const heading = xml(article.title)
    zip.file(id+'.xhtml',xhtml(article.title,`<h1>${heading}</h1>${content}<p><a href="${xml(article.url)}">Source</a></p>`))
    manifest += `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`
    spine += `<itemref idref="${id}"/>`
    toc += `<li><a href="${id}.xhtml">${heading}</a></li>`
  }
  zip.file('nav.xhtml',xhtml(title,`<nav epub:type="toc"><h1>Contents</h1><ol>${toc}</ol></nav>`))
  const creators = [...new Set(chapters.map(c=>c.article.author).filter(Boolean))]
  zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:identifier id="uid">urn:uuid:${crypto.randomUUID()}</dc:identifier>
      <dc:title>${xml(title)}</dc:title><dc:language>${xml(lang)}</dc:language>
      ${creators.map(name=>'<dc:creator>'+xml(name!)+'</dc:creator>').join('')}
      <meta property="dcterms:modified">${new Date().toISOString().slice(0,19)}Z</meta>
    </metadata><manifest>${manifest}</manifest><spine>${spine}</spine></package>`)
  return {bytes: await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}),missing}
}
