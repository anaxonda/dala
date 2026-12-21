// Temporary, signed measurement endpoint. No logging, cookies or ambient credentials.
const origin = 'https://anaxonda.github.io'
const agent = 'ArticleReader/1.0'
const dayLimit = 600
const spent = new Set()
let day = ''
const fail = (status, reason) => { throw {status, reason} }

export function publicIP(raw) {
  if (raw.includes(':')) {
    const ip = new URL('http://[' + raw + ']/').hostname.slice(1,-1)
    // Global unicast only, excluding special-use, documentation and 6to4.
    return /^[23][\da-f]{3}:/.test(ip) &&
      !/^(2001:(?:[\da-f]{1,2}|1[\da-f]{2}|db8):|2002:|3ff[0-f]:)/.test(ip)
  }
  const [a,b,c] = raw.split('.').map(Number)
  return /^\d+\.\d+\.\d+\.\d+$/.test(raw) && a>0 && a<224 && a!==10 && a!==127 &&
    !(a===100 && b>=64 && b<128) && !(a===169 && b===254) && !(a===172 && b>=16 && b<=31) &&
    !(a===192 && (b===168 || (b===0 && (c===0 || c===2)) || (b===88 && c===99))) &&
    !(a===198 && (b===18 || b===19 || (b===51 && c===100))) &&
    !(a===203 && b===0 && c===113)
}

export function target(value) {
  let u
  try { u = new URL(value) } catch { fail(400,'url') }
  const host=u.hostname.replace(/\.$/,'')
  if (!['https:','http:'].includes(u.protocol) || u.username || u.password || u.port ||
      !host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) ||
      /(^|\.)(localhost|local|lan|internal|invalid|test|onion|home\.arpa|workers\.dev)$/.test(host) ||
      /(^|\.)(?:translate(?:-pa)?\.googleapis\.com|translate\.google\.com)$/.test(host)) fail(400,'host')
  u.hash=''
  return u
}

async function limited(response, size) {
  if (Number(response.headers.get('content-length'))>size) fail(413,'size')
  const reader=response.body?.getReader()
  if (!reader) fail(502,'empty')
  const chunks=[]
  let total=0
  while (true) {
    const {done,value}=await reader.read()
    if (done) break
    total+=value.length
    if (total>size) { await reader.cancel(); fail(413,'size') }
    chunks.push(value)
  }
  const bytes=new Uint8Array(total)
  let offset=0
  for(const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.length }
  return bytes
}

const decode = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0))
async function authorize(params, env) {
  const now=Date.now(), today=new Date(now).toISOString().slice(0,10)
  if (today!==day) { spent.clear(); day=today }
  const seq=Number(params.get('n')), expires=Number(params.get('until'))
  if (!Number.isSafeInteger(seq) || seq<1 || seq>dayLimit || spent.has(seq) ||
      !Number.isSafeInteger(expires) || expires<now || expires>now+90000) fail(403,'permit')
  const data=new TextEncoder().encode([today,seq,expires,params.get('url')].join('\n'))
  const key=await crypto.subtle.importKey('raw',decode(env.VERIFIER),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  if (!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(params.get('sig')),data) ||
      spent.has(seq)) fail(403,'permit')
  spent.add(seq)
}

function challenged(bytes) {
  const sample=new TextDecoder().decode(bytes.subarray(0,256000))
  return /<(?:title|h1)[^>]*>\s*(?:just a moment|attention required!|verify (?:that )?you are human|verifying you are human|checking your browser)|id=["'](?:challenge-form|challenge-stage|cf-challenge-running)["']|window\._cf_chl_opt\s*=/i.test(sample)
}

export async function relay(request, env) {
  if(request.headers.get('Origin')!==origin) return new Response(null,{status:403})
  const headers=new Headers({
    'Access-Control-Allow-Origin':origin,
    'Access-Control-Expose-Headers':'X-Relay-Source, X-Relay-Requests, X-Relay-Error, X-Relay-Final',
    'Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'",
    'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
    'Content-Disposition':'attachment','Vary':'Origin'
  })
  let requests=0, redirects=0
  const signal=AbortSignal.timeout(17500)
  const respond=(body,status)=>{
    headers.set('X-Relay-Requests',String(requests))
    return new Response(body,{status,headers})
  }
  const send=(url,init={})=>{
    requests++
    return fetch(url,{...init,signal,redirect:'manual',cache:'no-store'})
  }
  async function json(url,init) {
    const r=await send(url,init)
    if(!r.ok) fail(502,'service')
    return JSON.parse(new TextDecoder().decode(await limited(r,65536)))
  }
  async function checkDNS(host) {
    const answers=await Promise.all(['A','AAAA'].map(async type=>{
      const data=await json('https://cloudflare-dns.com/dns-query?name='+encodeURIComponent(host)+'&type='+type,
        {headers:{Accept:'application/dns-json','User-Agent':agent}})
      if(data.Status!==0) fail(502,'dns')
      return (data.Answer||[]).filter(x=>x.type===1 || x.type===28).map(x=>x.data)
    }))
    if(!answers.flat().length || !answers.flat().every(publicIP)) fail(400,'private')
  }
  async function read(input,snapshot=false) {
    let u=target(input)
    for(;;){
      if(snapshot && (u.origin!=='https://web.archive.org' || !/^\/web\/\d{14}id_\//.test(u.pathname))) fail(502,'archive redirect')
      await checkDNS(u.hostname)
      const r=await send(u.href,{headers:{'User-Agent':agent, Accept:'text/html, application/xhtml+xml, image/*'}})
      if([301,302,303,307,308].includes(r.status)){
        await r.body?.cancel()
        if(++redirects>5 || !r.headers.has('location')) fail(502,'redirect')
        u=target(new URL(r.headers.get('location'),u).href)
        continue
      }
      if([403,429].includes(r.status) || r.headers.get('cf-mitigated')==='challenge'){
        await r.body?.cancel()
        return null
      }
      const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
      const image=/^image\/[\w.+-]+$/.test(type)
      if(!image && type!=='text/html' && type!=='application/xhtml+xml') fail(415,'type')
      const bytes=await limited(r,image?10000000:5000000)
      if(!image && challenged(bytes)) return null
      if(!r.ok) fail(502,'upstream')
      headers.set('Content-Type',type)
      if(!snapshot) headers.set('X-Relay-Final',u.href)
      return bytes
    }
  }
  try {
    if(request.method!=='GET') fail(405,'method')
    const params=new URL(request.url).searchParams
    const source=target(params.get('url'))
    const ip=request.headers.get('CF-Connecting-IP')
    if(!ip || !(await env.PER_IP.limit({key:ip})).success) fail(429,'rate')
    await authorize(params,env)
    const validation=await json('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:params.get('proof')||''})
    })
    if(!validation.success || (!env.TEST && validation.hostname!==new URL(origin).hostname)) fail(403,'verification')
    let bytes=await read(source.href)
    let via='live'
    if(!bytes){
      headers.set('X-Relay-Source','wayback-attempt')
      const data=await json('https://archive.org/wayback/available?url='+encodeURIComponent(source.href),{headers:{'User-Agent':agent}})
      const snap=data.archived_snapshots?.closest
      if(!snap?.available || String(snap.status)!=='200' || !/^\d{14}$/.test(snap.timestamp)) fail(502,'no snapshot')
      bytes=await read('https://web.archive.org/web/'+snap.timestamp+'id_/'+source.href,true)
      if(!bytes) fail(502,'archive blocked')
      via='wayback;'+snap.timestamp
    }
    headers.set('X-Relay-Source',via)
    return respond(bytes,200)
  } catch(error) {
    headers.set('X-Relay-Error',signal.aborted?'timeout':error?.reason||'network')
    return respond(null,error?.status||502)
  }
}
export default {fetch:relay}
