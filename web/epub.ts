import { translationCss } from './bilingual.ts'
import JSZip from 'jszip'
import { webUrl } from './drivers/shared.ts'
import { imageData, optimizeImage, type ImageOptions } from './media.ts'
import type { Article, Capture, Fetcher } from './types.ts'
import { sanitizeFragment } from './worker-sanitize.ts'

const xml = (s: string) => s.replace(/[&<>"]/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]!))
const xhtml = (title: string, body: string, language: string) =>
  `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${xml(language)}" xml:lang="${xml(language)}"><head><title>${xml(title)}</title><style>
  img.pt-portable-image-placeholder,img.pt-image-placeholder{display:none}
  img{max-width:100%;height:auto}img.wmamapbutton{width:1em;vertical-align:middle;margin-right:.25em}pre{white-space:pre-wrap}
  .post-meta,.missing-article{border:1px solid #aaa;padding:.5em 1em}
  .post-meta p,.missing-article p{margin:.4em 0}
  .hn-comments ol{list-style:none;padding-left:1em}
  .hn-comments>ol{padding-left:0}.hn-comments li{margin:.75em 0}
  .hn-comments ol ol{border-left:1px solid #aaa}
  .hn-comments ol ol ol ol ol ol ol{padding-left:.25em}
  .comment-header{border-bottom:1px solid #aaa;padding:.25em 0}
  .nav-bar{white-space:nowrap;margin-left:.5em}
  .nav-btn{display:inline-block;min-width:1.4em;text-align:center}
  .nav-btn.ghost{visibility:hidden}
  ${translationCss}
  </style></head><body>${body}</body></html>`

interface TocEntry {
  title: string
  href: string
  children?: TocEntry[]
}

function tocHtml(entries: TocEntry[]): string {
  return `<ol>${entries.map(({title,href,children}) =>
    `<li><a href="${xml(href)}">${xml(title)}</a>${children?.length ? tocHtml(children) : ''}</li>`).join('')}</ol>`
}

function tocNcx(title: string, identifier: string, entries: TocEntry[]): string {
  let playOrder = 0
  let depth = 0
  function navPoints(nodes: TocEntry[], level: number): string {
    return nodes.map(({title, href, children}) => {
      const order = ++playOrder
      depth = Math.max(depth, level)
      const nested = children?.length ? navPoints(children, level + 1) : ''
      return `<navPoint id="nav-${order}" playOrder="${order}">
        <navLabel><text>${xml(title)}</text></navLabel><content src="${xml(href)}"/>${nested}
      </navPoint>`
    }).join('')
  }
  const navMap = navPoints(entries, 1)
  return `<?xml version="1.0" encoding="UTF-8"?>
    <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
      <head>
        <meta name="dtb:uid" content="${xml(identifier)}"/>
        <meta name="dtb:depth" content="${depth}"/>
        <meta name="dtb:totalPageCount" content="0"/>
        <meta name="dtb:maxPageNumber" content="0"/>
      </head>
      <docTitle><text>${xml(title)}</text></docTitle>
      <navMap>${navMap}</navMap>
    </ncx>`
}

function titleTranslation({ titleTranslation: title }: Article): string {
  return title ? `<p class="bitextual-inline-translation bitextual-machine-translation" lang="${xml(title.language)}" xml:lang="${xml(title.language)}"><span class="bitextual-inline-content">${xml(title.text)}</span></p>` : ''
}

function articleMetadata(article: Article, savedAt: string): string {
  const hn = webUrl(article.url, article.url)
  if (!hn) return ''
  const saved = `<p class="dala-saved-meta"><strong>Saved:</strong> ${savedAt.slice(0,16).replace('T',' ')} UTC</p>`
  if (hn.hostname !== 'news.ycombinator.com' || !/^\/item\/?$/.test(hn.pathname)) {
    const details = [
      article.author && `<strong>Author:</strong> ${xml(article.author)}`,
      article.publicationDate && `<strong>Date:</strong> ${xml(article.publicationDate)}`,
    ].filter(Boolean).join(' | ')
    return `<div class="post-meta">
      ${hn.hostname==='local.invalid'?'':`<p><strong>Source:</strong> <a href="${xml(hn.href)}">${xml(article.siteName || hn.hostname)}</a></p>`}
      ${details ? '<p>'+details+'</p>' : ''}${saved}
    </div><hr/>`
  }
  const link = webUrl(article.linkedArticle?.url ?? article.missingLinkedArticle, article.url)
  const source = link ?? hn
  const linkedAuthor = article.linkedArticle?.author
  return `<div class="post-meta">
    <p><strong>Source:</strong> <a href="${xml(source.href)}">${xml(source.hostname)}</a></p>
    ${link ? `<p><strong>HN Source:</strong> <a href="${xml(hn.href)}">${xml(article.title)}</a></p>` : ''}
    ${linkedAuthor ? `<p><strong>By:</strong> ${xml(linkedAuthor)}</p>` : ''}
    ${article.author ? `<p><strong>Submitted by:</strong> ${xml(article.author)}</p>` : ''}
    ${saved}
  </div><hr/>`
}

interface ChapterContent {
  id: string
  title: string
  body: ParentNode
  heading?: string
  metadata?: string
}

export async function makeBook(
  title: string, chapters: {article: Article, page: Capture}[], fetcher?: Fetcher, lang?: string,
  images: ImageOptions = {},
) {
  if (!chapters.length) throw Error('Choose a page first.')
  const zip = new JSZip()
  zip.file('mimetype','application/epub+zip',{compression:'STORE'})
  zip.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  let manifest = '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
  manifest += '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
  let spine = '<itemref idref="nav"/>', missing = 0
  const toc: TocEntry[] = []
  const assets = new Map<string,string>()
  const missingByChapter: number[] = []
  const savedAt = new Date().toISOString()
  const preferredLanguage = lang && lang !== 'und' ? lang : undefined
  const languages = [...new Set(chapters.map(c=>c.article.language || 'en'))]
  const bookLanguage = preferredLanguage ?? (languages.length === 1 ? languages[0] : 'mul')
  async function writeChapter(
    { id, title, body, heading = title, metadata = '' }: ChapterContent, article: Article, page: Capture,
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
      if (images.noImages) {
        img.remove()
        continue
      }
      let path: string|undefined
      const candidates = [img.getAttribute('src'), img.getAttribute('data-dala-image-fallback')]
      img.removeAttribute('data-dala-image-fallback')
      for (const raw of candidates) {
        if (!raw) continue
        try {
          const src = new URL(raw,page.url).href
          path = assets.get(src)
          if (path) break
          const original = await imageData(src,page,fetcher)
          if (!original?.bytes.length) continue
          const image = await optimizeImage(original,images)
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
    const chapterLanguage = preferredLanguage ?? article.language ?? 'en'
    const source=new URL(article.url).hostname==='local.invalid'?'':`<p><a href="${xml(article.url)}">Source</a></p>`
    zip.file(id+'.xhtml',xhtml(title,`<h1>${xml(heading)}</h1>${metadata}${content}${notice}${source}`,chapterLanguage))
    manifest += `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`
    spine += `<itemref idref="${id}"/>`
    return chapterMissing
  }

  // PDF contents and note references may point forward across spine items.
  const pdfAnchors=new Map<string,Map<string,string>>()
  for(const [i,{page,article}] of chapters.entries()){
    if(!page.pdf) continue
    const anchors=pdfAnchors.get(page.url) ?? new Map<string,string>()
    for(const [,id] of article.html.matchAll(/\bid="(pdf-[\w-]+)"/g)) anchors.set(id,'c'+i+'.xhtml')
    pdfAnchors.set(page.url,anchors)
  }
  for (const [i,{article,page}] of chapters.entries()) {
    const fragment = sanitizeFragment(article.html, {
      FORBID_TAGS:['svg','math','style','form','input','button','audio','video','source','track','link','meta','base'],
      ALLOWED_ATTR:['class','src','href','alt','title','id','colspan','rowspan','lang','dir','epub:type','role','data-dala-image-fallback'],
      ALLOW_DATA_ATTR:false,
    })
    if (!fragment) throw Error("Could not sanitize article")
    const id = 'c'+i
    const discussions: ChapterContent[] = []
    for (const section of Array.from(fragment.children)) {
      if (!section.matches('section.comments')) continue
      const heading = section.firstElementChild
      const title = heading?.textContent?.trim()
      if (!heading?.matches('h2') || !title) continue
      // Older saved articles also contain driver-generated comment sections.
      if (!article.discussionLayout && !/^(Comments|(?:HN|Reddit|Substack) Comments)$/.test(title)) continue
      heading.remove()
      section.remove()
      discussions.push({
        id:`${id}-discussion-${discussions.length+1}`,title,body:section,
        heading:section.classList.contains('hn-comments') ? article.discussionHeading : undefined,
      })
    }
    const main = {id,title:article.linkedArticle?.title || article.title,body:fragment,metadata:titleTranslation(article)+articleMetadata(article,savedAt)}
    const chapterFilesByAnchor = pdfAnchors.get(page.url) ?? new Map<string, string>()
    for (const chapter of [main, ...discussions]) {
      for (const element of chapter.body.querySelectorAll('[id]')) {
        if (!chapterFilesByAnchor.has(element.id)) chapterFilesByAnchor.set(element.id, chapter.id+'.xhtml')
      }
    }
    let chapterMissing = 0
    let articleEntry: TocEntry | undefined
    if (!discussions.length || fragment.textContent?.trim() || fragment.children.length) {
      chapterMissing += await writeChapter(main,article,page,chapterFilesByAnchor)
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
      chapterMissing += await writeChapter(discussion,article,page,chapterFilesByAnchor)
      const entry = {title:discussion.title,href:discussion.id+'.xhtml'}
      if (articleEntry && (chapters.length > 1 || article.discussionLayout !== 'siblings')) {
        (articleEntry.children ??= []).push(entry)
      } else toc.push(entry)
    }
    missingByChapter.push(chapterMissing)
    missing += chapterMissing
  }
  const cover = chapters.length === 1 && chapters[0].article.coverUrl
  if (cover && !images.noImages && !assets.has(cover)) {
    try {
      const data = await imageData(cover,chapters[0].page,fetcher)
      if (data) {
        const image = await optimizeImage(data,images)
        const path = "cover."+image.extension
        zip.file(path,image.bytes,{compression:"STORE"})
        manifest += `<item id="cover" href="${path}" media-type="${image.type}" properties="cover-image"/>`
      }
    } catch { /* The captioned lead remains readable without the optional cover. */ }
  }
  zip.file('nav.xhtml',xhtml(title,`<nav epub:type="toc"><h1>Contents</h1>${tocHtml(toc)}</nav>`,bookLanguage))
  const identifier = `urn:uuid:${crypto.randomUUID()}`
  zip.file('toc.ncx',tocNcx(title,identifier,toc))
  const creators = [...new Set(chapters.map(c=>c.article.author || 'Webpage'))]
  const sources = new Set<string>()
  for (const { article } of chapters) {
    for (const value of [article.url, article.linkedArticle?.url ?? article.missingLinkedArticle]) {
      const source = webUrl(value,article.url)
      if (source && source.hostname!=="local.invalid") sources.add(source.href)
    }
  }
  zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:identifier id="uid">${identifier}</dc:identifier>
      <dc:title>${xml(title)}</dc:title><dc:language>${xml(bookLanguage)}</dc:language>
      ${creators.map(name=>'<dc:creator>'+xml(name)+'</dc:creator>').join('')}
      ${Array.from(sources,source=>'<dc:source>'+xml(source)+'</dc:source>').join('')}
      <dc:date>${savedAt}</dc:date>
      <meta name="dala:saved_at" content="${savedAt}"/>
      <meta property="dcterms:modified">${savedAt.slice(0,19)}Z</meta>
    </metadata><manifest>${manifest}</manifest><spine toc="ncx">${spine}</spine></package>`)
  return {bytes: await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}), missing, missingByChapter}
}
