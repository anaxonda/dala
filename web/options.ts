import type { ExtensionOptions } from './extension-options.ts'
import { mountTranslationOptions } from './translation-options.ts'
import type { AnthropicSettings, PopupTranslationSettings } from './translation-options.ts'

const field = (id:string)=>document.getElementById(id) as HTMLInputElement
const checks = ['grayscale','thumbnails','hnComments','archive','forum','newestFirst','includeCookies','openBlocked'] as const

export function optionsForm(extension:boolean, status:(s:string)=>void) {
  const area=field('translation-options')
  let translation=mountTranslationOptions(area,status)
  function applyTranslation(settings:PopupTranslationSettings, anthropic?:AnthropicSettings) {
    translation=mountTranslationOptions(area,status,settings,anthropic)
  }
  field('extension-options').hidden=!extension
  function refresh() {
    const pdf=field('format').value==='pdf'
    field('download').textContent=pdf?'Print / Save as PDF':'Download EPUB'
    field('paper').hidden=!pdf
    field('forum-fields').hidden=!field('forum').checked
    field('feed-fields').hidden=!field('feed').checked
    field('grayscale').disabled=field('images').value==='none'
  }
  field('format').addEventListener('change',refresh)
  field('settings').addEventListener('change',refresh)
  document.querySelector<HTMLAnchorElement>('a[href="#settings"]')!.onclick=()=>{
    document.querySelector<HTMLDetailsElement>('#settings')!.open=true
  }
  refresh()
  return {
    applyTranslation,
    apply(options:ExtensionOptions,settings:PopupTranslationSettings,anthropic?:AnthropicSettings) {
      for(const name of checks) field(name).checked=options[name]
      field('format').value=options.outputFormat
      field('size').value=options.pdfPageSize
      field('images').value=options.noImages?'none':options.imagePreset
      field('comments').value=options.commentsOnly?'only':options.noComments?'none':'all'
      field('forumPages').value=options.forumPages
      field('maxForumPages').value=String(options.maxForumPages??'')
      field('feed').checked=!!(options.startDate || options.endDate)
      field('startDate').value=options.startDate
      field('endDate').value=options.endDate
      applyTranslation(settings,anthropic)
      refresh()
    },
    read() {
      const feed=field('feed').checked
      const forum=field('forum').checked
      const preset=field('images').value
      return {
        ...translation(),
        outputFormat:field('format').value,
        pdfPageSize:field('size').value as ExtensionOptions['pdfPageSize'],
        imagePreset:preset==='none'?undefined:preset as ExtensionOptions['imagePreset'],
        noImages:preset==='none',grayscale:field('grayscale').checked,
        thumbnails:field('thumbnails').checked,
        noComments:field('comments').value==='none',commentsOnly:field('comments').value==='only',
        hnComments:field('hnComments').checked,archive:field('archive').checked,
        forum,forumPages:forum?field('forumPages').value:'',
        maxForumPages:forum && field('maxForumPages').value?Number(field('maxForumPages').value):undefined,
        feed,startDate:feed?field('startDate').value:'',endDate:feed?field('endDate').value:'',
        newestFirst:field('newestFirst').checked,
        includeCookies:extension && field('includeCookies').checked,
        openBlocked:extension && field('openBlocked').checked,
      }
    },
  }
}
