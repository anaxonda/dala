// Serialized into the bookmark so even a publisher blocking capture.js can
// use the original tap. Keep this function independent of module variables.
export function storyTab() {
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

  // Keep the thread when a browser permits only one new window per tap.
  const receiver=open('','_blank')
  function launch(){
    const article=open(url.href,'_blank')
    if(article) article.opener=null
    return article
  }
  if(!launch()){
    const button=document.createElement('button')
    button.setAttribute('data-dala-open','')
    button.textContent='Article missing: Open it'
    button.style.cssText='position:fixed;top:72px;left:12px;z-index:2147483647;padding:12px;background:#116451;color:white;font:16px system-ui'
    button.onclick=()=>{if(launch()) button.remove()}
    document.body.prepend(button)
  }
  return receiver
}
