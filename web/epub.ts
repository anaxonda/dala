import JSZip from 'jszip'
import createDOMPurify from 'dompurify'
import { imageData } from './media.ts'
import type { Article, Capture, Fetcher } from './types.ts'

const xml = (s: string) => s.replace(/[&<>"]/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]!))
const xhtml = (title: string, body: string) =>
  `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xml(title)}</title><style>img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`

interface TocEntry {
  title: string
  href: string
  children?: TocEntry[]
}

function tocHtml(entries: TocEntry[]): string {
  return `<ol>${entries.map(({title,href,children}) =>
    `<li><a href="${xml(href)}">${xml(title)}</a>${children?.length ? tocHtml(children) : ''}</li>`).join('')}</ol>`
}

export async function makeBook(title: string, chapters: {article: Article, page: Capture}[], fetcher?: Fetcher, lang?: string) {
  if (!chapters.length) throw Error('Choose a page first.')
  const zip = new JSZip()
  zip.file('mimetype','application/epub+zip',{compression:'STORE'})
  zip.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  let manifest = '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
  let spine = '', missing = 0
  const toc: TocEntry[] = []
  const assets = new Map<string,string>()
  const missingByChapter: number[] = []
  const purifier = createDOMPurify(window)
  async function writeChapter(
    id: string, chapterTitle: string, body: ParentNode, article: Article, page: Capture,
    chapterFilesByAnchor: Map<string, string>,
  ): Promise<number> {
    let chapterMissing = 0
    const localAnchors = new Set(Array.from(body.querySelectorAll('[id]'), element => element.id))
    for (const a of body.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')!
      if (!/^(https?:|mailto:|#)/i.test(href)) a.removeAttribute('href')
      if (href.startsWith('#') && !localAnchors.has(href.slice(1))) {
        const chapterFile = chapterFilesByAnchor.get(href.slice(1))
        if (chapterFile) a.setAttribute('href', chapterFile + href)
      }
    }
    for (const img of body.querySelectorAll('img')) {
      let path: string|undefined
      const candidates = [img.getAttribute('src'), img.getAttribute('data-dala-image-fallback')]
      img.removeAttribute('data-dala-image-fallback')
      for (const raw of candidates) {
        if (!raw) continue
        try {
          const src = new URL(raw,page.url).href
          path = assets.get(src)
          if (path) break
          const image = await imageData(src,page,fetcher)
          if (!image?.bytes.length) continue
          const id = 'img'+assets.size
          path = id+'.'+image.extension
          // Recompressing a large JPEG or PNG stalls the browser on photo essays.
          zip.file(path,image.bytes,{compression:image.extension==='svg'?'DEFLATE':'STORE'})
          assets.set(src,path)
          manifest += `<item id="${id}" href="${path}" media-type="${image.type}"/>`
          break
        } catch { /* A responsive image can still have a working fallback. */ }
      }
      if (path) img.setAttribute('src',path)
      else { chapterMissing++; img.replaceWith(img.alt) }
    }
    const notice = chapterMissing
      ? `<p>${chapterMissing} ${chapterMissing === 1 ? 'image was' : 'images were'} left out of this chapter because ${chapterMissing === 1 ? 'it could' : 'they could'} not be saved.</p>`
      : ''
    const content = new XMLSerializer().serializeToString(body)
    zip.file(id+'.xhtml',xhtml(chapterTitle,`<h1>${xml(chapterTitle)}</h1>${content}${notice}<p><a href="${xml(article.url)}">Source</a></p>`))
    manifest += `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`
    spine += `<itemref idref="${id}"/>`
    return chapterMissing
  }

  for (const [i,{article,page}] of chapters.entries()) {
    const fragment = purifier.sanitize(article.html, {
      RETURN_DOM_FRAGMENT:true,
      FORBID_TAGS:['svg','math','style','form','input','button','audio','video','source','track','link','meta','base'],
      ALLOWED_ATTR:['class','src','href','alt','title','id','colspan','rowspan','lang','dir','data-dala-image-fallback'],
      ALLOW_DATA_ATTR:false,
    })
    if (!fragment) throw Error("Could not sanitize article")
    const id = 'c'+i
    const discussions = []
    for (const section of Array.from(fragment.children)) {
      if (!section.matches('section.comments')) continue
      const heading = section.firstElementChild
      const title = heading?.textContent?.trim()
      if (!heading?.matches('h2') || !title) continue
      // Older saved articles also contain driver-generated comment sections.
      if (!article.discussionLayout && !/^(Comments|(?:HN|Reddit|Substack) Comments)$/.test(title)) continue
      heading.remove()
      section.remove()
      discussions.push({id:`${id}-discussion-${discussions.length+1}`,title,body:section})
    }
    const chapterFilesByAnchor = new Map<string, string>()
    for (const chapter of [{id,body:fragment}, ...discussions]) {
      for (const element of chapter.body.querySelectorAll('[id]')) {
        if (!chapterFilesByAnchor.has(element.id)) chapterFilesByAnchor.set(element.id, chapter.id+'.xhtml')
      }
    }
    let chapterMissing = 0
    let articleEntry: TocEntry | undefined
    if (!discussions.length || fragment.textContent?.trim() || fragment.children.length) {
      chapterMissing += await writeChapter(id,article.title,fragment,article,page,chapterFilesByAnchor)
      articleEntry = {
        title: chapters.length > 1 ? article.title : article.tocTitle ?? article.title,
        href: id+'.xhtml',
        children: article.pageNavigation ? Array.from(fragment.children)
          .filter(heading => heading.matches('h2') && /^page_\d+$/.test(heading.id))
          .map(heading => ({title:heading.textContent ?? '', href:`${id}.xhtml#${heading.id}`})) : [],
      }
      toc.push(articleEntry)
    }
    for (const discussion of discussions) {
      chapterMissing += await writeChapter(discussion.id,discussion.title,discussion.body,article,page,chapterFilesByAnchor)
      const entry = {title:discussion.title,href:discussion.id+'.xhtml'}
      if (articleEntry && (chapters.length > 1 || article.discussionLayout !== 'siblings')) {
        (articleEntry.children ??= []).push(entry)
      } else toc.push(entry)
    }
    missingByChapter.push(chapterMissing)
    missing += chapterMissing
  }
  zip.file('nav.xhtml',xhtml(title,`<nav epub:type="toc"><h1>Contents</h1>${tocHtml(toc)}</nav>`))
  const creators = [...new Set(chapters.map(c=>c.article.author || 'Webpage'))]
  const languages = [...new Set(chapters.map(c=>c.article.language || 'en'))]
  const bookLanguage = lang && lang !== 'und' ? lang : languages.length === 1 ? languages[0] : 'mul'
  zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:identifier id="uid">urn:uuid:${crypto.randomUUID()}</dc:identifier>
      <dc:title>${xml(title)}</dc:title><dc:language>${xml(bookLanguage)}</dc:language>
      ${creators.map(name=>'<dc:creator>'+xml(name)+'</dc:creator>').join('')}
      <meta property="dcterms:modified">${new Date().toISOString().slice(0,19)}Z</meta>
    </metadata><manifest>${manifest}</manifest><spine>${spine}</spine></package>`)
  return {bytes: await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}), missing, missingByChapter}
}
