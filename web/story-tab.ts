// Serialized into the bookmark so even a publisher blocking capture.js can
// use the original tap. Keep this function independent of module variables.
export function storyTab(receiver?:Window|null) {
  const {hostname,pathname,search} = location
  let href
  if (hostname==='news.ycombinator.com' && pathname==='/item' && new URLSearchParams(search).has('id')) {
    href=document.querySelector<HTMLAnchorElement>('.titleline > a')?.href
  } else if (/(^|\.)reddit\.com$/.test(hostname) && pathname.includes('/comments/')) {
    const post=document.querySelector('shreddit-post,.sitetable > .thing.link')
    if (post?.querySelector('[slot="text-body"], .usertext-body .md')) return
    href=post?.getAttribute('content-href') || post?.getAttribute('data-url') ||
      post?.querySelector<HTMLAnchorElement>('a.title')?.href
  }
  if(!href) return
  const url=new URL(href,location.href)
  if(!/^https?:$/.test(url.protocol) || url.username || url.password || url.hostname===hostname ||
    /(^|\.)(reddit\.com|redd\.it)$/.test(url.hostname) || /\.(png|jpe?g|gif|webp|mp4)$/i.test(url.pathname)) return

  function launch(){
    try {
      const article=open(url.href,'_blank')
      if(article) article.opener=null
      return article
    } catch { return null }
  }
  document.querySelector('[data-dala-open]')?.remove()
  if(launch()) return null
  const panel=document.createElement('div')
  panel.dataset.dalaOpen=url.href
  panel.setAttribute('role','region')
  panel.setAttribute('aria-label','Add the linked article')
  panel.style.cssText='position:fixed;top:12px;left:12px;z-index:2147483647;width:min(320px,85vw);padding:14px;border-radius:10px;background:#fff;color:#123;box-shadow:0 2px 16px #0005;font:16px/1.5 system-ui;overflow-wrap:anywhere'
  const close=document.createElement('button')
  close.textContent='×'
  close.setAttribute('aria-label','Dismiss')
  close.style.cssText='float:right;font:24px system-ui;padding:4px 12px'
  const button=document.createElement('button')
  button.textContent='Open article'
  button.style.cssText='padding:12px;background:#116451;color:white;font:16px system-ui'
  function reused(e:MessageEvent){
    if(receiver && e.source===receiver && e.data?.openingStory===url.href) dismiss()
  }
  function dismiss(){
    removeEventListener('message',reused)
    panel.remove()
  }
  function cancel(){
    dismiss()
    receiver?.postMessage({cancelStory:true},'*')
  }
  close.onclick=cancel
  button.onclick=()=>{if(launch()) cancel()}
  panel.append(close,'The article is on '+url.hostname+'.',document.createElement('br'),
    '1. Tap ',button,document.createElement('br'),'2. Tap the bookmarklet there.')
  document.body.prepend(panel)
  addEventListener('message',reused)
  setTimeout(()=>removeEventListener('message',reused),90000)
  return panel
}
