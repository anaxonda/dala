import JSZip from 'jszip'
import type { Book } from './store.ts'

export async function bookReaderHtml(book: Book, extension: boolean) {
  const url=new URL('bitextual.js',document.baseURI).href
  const {readerHtml}=await import(url) as typeof import('./vendor/bitextual.js')
  const html=await readerHtml(book.bytes,{resizeImage:false,bookId:book.id})
  const parser=new DOMParser()
  const doc=parser.parseFromString(html,'text/html')

  const back=doc.createElement('button')
  back.id='close-reader'
  back.setAttribute('aria-label','Close reader')
  back.title='Back to My books'
  back.textContent='← Dala'
  const save=doc.createElement('button')
  save.id='download-reader'
  save.textContent='Save EPUB'
  // Back at the start, before the contents; Save at the end
  doc.querySelector('.bar')!.prepend(back)
  doc.querySelector('.bar')!.append(save)
  doc.querySelector('.bar-title')?.setAttribute('title',book.title)
  if(doc.documentElement.hasAttribute('data-plain')) {
    doc.querySelector('#search')?.setAttribute('aria-label','Search book')
    if(doc.documentElement.dataset.sourceCode==='und') doc.querySelector('.langs')?.remove()
  }

  const zip=await JSZip.loadAsync(book.bytes)
  const container=parser.parseFromString(await zip.file('META-INF/container.xml')?.async('string') ?? '', 'application/xml')
  const path=container.getElementsByTagNameNS('*','rootfile')[0]?.getAttribute('full-path')
  const metadata=path && parser.parseFromString(await zip.file(path)?.async('string') ?? '', 'application/xml')
  const title=doc.querySelector('.titlepage')!
  let saved=''
  const sources=new Set<string>()
  if(metadata) {
    saved=metadata.querySelector('meta[name="dala:saved_at"]')?.getAttribute('content') || ''
    for(const source of metadata.getElementsByTagNameNS('*','source')) {
      sources.add(source.textContent.trim())
    }
  }
  // Older Python exports kept the source and save date in the chapter.
  for(const label of doc.querySelectorAll('.chapter .src > strong:first-child')) {
    const text=label.textContent?.trim()
    const container=label.parentElement!
    if(text==='Source:' || text==='HN Source:') {
      const href=container.querySelector('a[href]')?.getAttribute('href')
      if(href) sources.add(href)
    }
    if(text==='Saved:' && !saved) saved=container.textContent?.replace(/^Saved:\s*/,'') || ''
  }
  for(const link of doc.querySelectorAll('.chapter a[href]')) {
    if(link.textContent?.trim()==='Source') sources.add(link.getAttribute('href')!)
  }
  if(!saved && metadata) saved=metadata.querySelector('meta[property="dcterms:modified"]')?.textContent || ''
  if(saved) {
    const date=doc.createElement('p')
    date.textContent='Saved '+saved.replace(/T(\d\d:\d\d).*Z$/, ' $1 UTC')
    title.append(date)
  }
  const line=doc.createElement('p')
  line.append('Sources · ')
  for(const raw of sources) {
    if(!/^https?:\/\//i.test(raw) || !URL.canParse(raw)) continue
    const url=new URL(raw)
    if(url.username || url.password) continue
    if(line.children.length) line.append(' · ')
    const link=doc.createElement('a')
    link.href=url.href
    link.title=url.href
    link.textContent=url.hostname
    line.append(link)
  }
  if(line.children.length) title.append(line)
  const chapters=doc.querySelector('#toc ol')
  if(chapters?.children.length) {
    const contents=doc.createElement('nav')
    contents.setAttribute('aria-label','Chapters')
    const heading=doc.createElement('h2')
    heading.textContent='Contents'
    contents.append(heading,chapters.cloneNode(true))
    title.append(contents)
  }
  doc.querySelector('.titlepage .made-with')?.remove()
  const credit=doc.querySelector<HTMLAnchorElement>('main > footer a')
  if(credit) {
    credit.href='https://anaxonda.github.io/dala/'
    credit.textContent='Dala'
  }
  for(const link of doc.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if(!/^https?:/i.test(link.getAttribute('href') ?? '')) continue
    link.target='_blank'
    link.rel='noopener noreferrer'
  }

  if(extension) {
    const script=doc.querySelector('body > script:last-child')!
    script.textContent=''
    script.setAttribute('src','reader.js')
  }
  return '<!doctype html>\n'+doc.documentElement.outerHTML
}
