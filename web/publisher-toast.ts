// Self-contained for the initial paint and publishers that block capture.js.
// The hosted collector reuses this exact instance, including its dismissed state.
export function publisherToast(site:string) {
  const doc=document
  const make=doc.createElement.bind(doc)
  doc.querySelector('[data-dala-toast]')?.remove()
  const host=make('div')
  host.dataset.dalaToast=''
  host.popover='manual'
  // Important inline declarations protect the host itself. The closed shadow
  // tree protects the contents without requiring a CSP inline style sheet.
  host.style.cssText='all:initial;display:block;position:fixed;inset:auto 12px max(16px,env(safe-area-inset-bottom)) 12px;z-index:2147483647;margin:auto;max-width:440px;color-scheme:light dark;background:Canvas;color:CanvasText;border:1px solid;border-radius:14px;box-shadow:0 4px 20px #0005;font:600 16px/1.4 system-ui;cursor:pointer;overflow-wrap:anywhere'.replace(/;|$/g,'!important;')
  const box=make('div'), text=make('span'), action=make('a'), close=make('button')
  box.style.cssText='display:flex;align-items:center;gap:10px;padding:6px 12px'
  text.setAttribute('role','status')
  action.href=site
  action.target='_blank'
  action.rel='noopener'
  action.textContent='Open list'
  action.style.cssText='white-space:nowrap;color:LinkText;padding:10px 0'
  close.textContent='×'
  close.setAttribute('aria-label','Dismiss')
  close.style.cssText='font:24px system-ui;cursor:pointer'
  box.append(text)
  host.attachShadow({mode:'closed'}).append(box)
  doc.documentElement.append(host)
  try{host.showPopover()}catch{}
  let timer:number
  let background=doc.hidden
  const changed=()=>{background ||= doc.hidden}
  function dismiss(){
    clearTimeout(timer)
    doc.removeEventListener('visibilitychange',changed)
    removeEventListener('pagehide',dismiss)
    host.remove()
  }
  host.onclick=dismiss
  addEventListener('pagehide',dismiss)
  doc.addEventListener('visibilitychange',changed)
  function show(message:string,ms=60000){
    if(!host.isConnected) return
    clearTimeout(timer)
    action.remove()
    close.remove()
    text.textContent=message
    if(ms) timer=window.setTimeout(()=>ms===4000?dismiss():show('Timed out',0),ms)
    else box.append(close)
  }
  show('Reading this page…')
  return {
    show,
    pictures:(n:number,m:number)=>show('Collecting pictures… '+n+'/'+m),
    sending:(name:string)=>show('Sending to '+name+'…'),
    blocked:()=>show('Pop-up blocked: allow pop-ups for this site, then tap again',0),
    failed:()=>show('This page blocked reading',0),
    added(thread?:boolean,tab?:Window|null){
      const title=doc.title.trim().replace(/\s+/g,' ')
      show(thread?'Added the thread. Opening the article — tap the bookmarklet there too.':'Added ✓ '+(title.length>48?title.slice(0,47)+'…':title),4000)
      if(!thread && !background && !doc.hidden && tab){
        action.onclick=e=>{if(!tab.closed){tab.focus();e.preventDefault()}}
        box.append(action)
      }
    }
  }
}
