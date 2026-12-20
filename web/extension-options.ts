import type { Capture } from './types.ts'

type Scalar = string | boolean

export interface ExtensionOptions {
  outputFormat:'epub'|'pdf'
  pdfPageSize:'letter'|'a4'|'ereader'
  imagePreset:'compact'|'balanced'|'full'
  grayscale:boolean
  noImages:boolean
  noComments:boolean
  hnComments:boolean
  commentsOnly:boolean
  archive:boolean
  forum:boolean
  forumPages:string
  maxForumPages?:number
  thumbnails:boolean
  startDate:string
  endDate:string
  newestFirst:boolean
  includeCookies:boolean
  openBlocked:boolean
  translation:Record<string,Scalar>
}

export interface ExtensionJob {
  captures:Capture|Capture[]
  title:string
  options:ExtensionOptions
}

const translationKeys=[
  'translation_enabled','translation_provider','translation_target_lang','translation_source_lang',
  'translation_display','translation_scope','translation_glossary','translation_cache',
  'llm_provider','llm_model','summary',
]

export function extensionOptions(saved:Record<string,unknown> = {}):ExtensionOptions {
  const text=(value:unknown)=>typeof value==='string'?value.trim():''
  const maxForumPages=Number(saved.max_pages)
  const translation:Record<string,Scalar>={}
  for(const key of translationKeys){
    const value=saved[key]
    if(typeof value==='string' || typeof value==='boolean') translation[key]=value
  }
  const imagePreset=saved.image_preset
  const pdfPageSize=saved.pdf_page_size
  return {
    outputFormat:saved.output_format==='pdf'?'pdf':'epub',
    pdfPageSize:pdfPageSize==='a4'?'a4':pdfPageSize==='kobo_clara' || pdfPageSize==='ereader'?'ereader':'letter',
    imagePreset:imagePreset==='compact' || imagePreset==='full'?imagePreset:'balanced',
    grayscale:saved.image_color==='grayscale',
    noImages:saved.no_images===true,
    noComments:saved.no_comments===true,
    hnComments:saved.hn_comments===true,
    commentsOnly:saved.no_article===true,
    archive:saved.archive===true,
    forum:saved.forum===true,
    forumPages:text(saved.pages),
    maxForumPages:Number.isSafeInteger(maxForumPages) && maxForumPages>0?maxForumPages:undefined,
    thumbnails:saved.thumbnails===true,
    startDate:text(saved.start_date),
    endDate:text(saved.end_date),
    newestFirst:saved.date_sort==='desc',
    includeCookies:saved.forum===true || saved.include_cookies!==false,
    openBlocked:saved.browser_challenge_action==='user_browser',
    translation,
  }
}
