// Public relay. No cookies, request logging or test credentials.
const defaultOrigin = 'https://anaxonda.github.io'
const defaultHostname = 'anaxonda.github.io'
const dailyLimit = 20000
const agent = 'ArticleReader/1.0'
const fail = (status, reason) => { throw {status, reason} }

export function publicIP(raw) {
  if (raw.includes(':')) {
    const ip = new URL('http://[' + raw + ']/').hostname.slice(1,-1)
    // Global unicast only, excluding special-use, documentation and 6to4.
    return /^[23][\da-f]{3}:/.test(ip) &&
      !/^(2001:(?:[\da-f]{1,2}|1[\da-f]{2}|db8):|2002:|3ff[0-f]:)/.test(ip)
  }
  const [a,b,c] = raw.split('.').map(Number)
  return raw.split('.').every(n=>Number(n)<=255) && /^\d+\.\d+\.\d+\.\d+$/.test(raw) && a>0 && a<224 && a!==10 && a!==127 &&
    !(a===100 && b>=64 && b<128) && !(a===169 && b===254) && !(a===172 && b>=16 && b<=31) &&
    !(a===192 && (b===168 || (b===0 && (c===0 || c===2)) || (b===88 && c===99))) &&
    !(a===198 && (b===18 || b===19 || (b===51 && c===100))) &&
    !(a===203 && b===0 && c===113)
}

export function target(value) {
  let u
  try { u = new URL(value) } catch { fail(400,'url') }
  const host=u.hostname.replace(/\.$/,'')
  if (!/^[a-z0-9.-]+$/.test(host) || host.includes('..') || !['https:','http:'].includes(u.protocol) || u.username || u.password || u.port ||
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

// One named object for all locations. A single conditional statement reserves a
// unit before any publisher request. Only a UTC day and integer survive.
export class DailyBudget {
  constructor(ctx) {
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS budget (id INTEGER PRIMARY KEY, day TEXT, used INTEGER)')
  }

  fetch(request) {
    const today = new Date().toISOString().slice(0,10)
    if (request?.url === 'https://budget.invalid/usage') {
      const [row] = this.sql.exec('SELECT used FROM budget WHERE id=1 AND day=?', today).toArray()
      return Response.json({day:today, used:row?.used ?? 0})
    }
    const rows = this.sql.exec(`
      INSERT INTO budget VALUES (1, ?, 1)
      ON CONFLICT(id) DO UPDATE SET day=excluded.day,
        used=CASE WHEN day=excluded.day THEN used+1 ELSE 1 END
      WHERE day<excluded.day OR (day=excluded.day AND used<${dailyLimit})
      RETURNING used`, today).toArray()
    return new Response(null, {status:rows.length ? 204 : 429})
  }
}

async function session(env, origin, ip, token) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_KEY),
    {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify'])
  const data = exp => enc.encode([origin,ip,exp].join('\n'))
  if (token === undefined) {
    const expires = Date.now()+10*60*1000
    const sig = await crypto.subtle.sign('HMAC',key,data(expires))
    return {expires,token:expires+'.'+btoa(String.fromCharCode(...new Uint8Array(sig)))}
  }
  if (!/^\d{13}\.[A-Za-z0-9+/]{43}=$/.test(token)) return false
  const [expires,sig] = token.split('.')
  return Number(expires)>Date.now() &&
    crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(sig),x=>x.charCodeAt(0)),data(expires))
}

function challenged(bytes) {
  const sample=new TextDecoder().decode(bytes.subarray(0,256000))
  return /<(?:title|h1)[^>]*>\s*(?:just a moment|attention required!|verify (?:that )?you are human|verifying you are human|checking your browser)|id=["'](?:challenge-form|challenge-stage|cf-challenge-running)["']|window\._cf_chl_opt\s*=/i.test(sample)
}

async function usage(request, env) {
  const headers = {'Cache-Control':'no-store'}
  const empty = status => new Response(null, {status, headers})
  if (request.method !== 'GET') return empty(405)
  try {
    const ip = request.headers.get('CF-Connecting-IP')
    if (!ip || !(await env.PER_IP.limit({key:ip})).success) return empty(429)
    const budget = env.BUDGET.get(env.BUDGET.idFromName('global'))
    const result = await budget.fetch(new Request('https://budget.invalid/usage'))
    if (!result.ok) return empty(503)
    const {day,used} = await result.json()
    return Response.json({day, used, limit:dailyLimit, enabled:env.ENABLED==='yes'}, {headers})
  } catch {
    return empty(503)
  }
}

export async function relay(request, env) {
  if (new URL(request.url).pathname === '/usage') return usage(request, env)
  const origin = env.ALLOWED_ORIGIN ?? defaultOrigin
  const hostname = env.TURNSTILE_HOSTNAME ?? defaultHostname
  if (request.headers.get('Origin') !== origin) return new Response(null, {status:403})
  try {
    const reader = new URL(origin)
    if (reader.protocol !== 'https:' || reader.origin !== origin) return new Response(null, {status:403})
  } catch {
    return new Response(null, {status:403})
  }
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
      const r=await send(u.href,{headers:{'User-Agent':agent, Accept:'text/html, application/xhtml+xml, application/pdf, application/json, image/*'}})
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
      const pdf=type==='application/pdf'
      // a Substack post's public comments are the only data passed on
      const comments=type==='application/json' && !snapshot && /^\/api\/v1\/posts?\/\d+\/comments$/.test(u.pathname)
      if(!image && !pdf && !comments && type!=='text/html' && type!=='application/xhtml+xml') fail(415,'type')
      const bytes=await limited(r,image||pdf?10000000:5000000)
      if(pdf && !new TextDecoder().decode(bytes.subarray(0,1024)).startsWith('%PDF-')) fail(415,'type')
      if(!image && !pdf && challenged(bytes)) return null
      if(!r.ok) fail(502,'upstream')
      headers.set('Content-Type',type)
      if(!snapshot) headers.set('X-Relay-Final',u.href)
      return bytes
    }
  }
  try {
    if (request.method==='OPTIONS' && request.headers.get('Access-Control-Request-Method')==='GET') {
      headers.set('Access-Control-Allow-Methods','GET')
      headers.set('Access-Control-Allow-Headers','Authorization')
      headers.set('Access-Control-Max-Age','600')
      return respond(null,204)
    }
    if (request.method!=='GET') fail(405,'method')
    if (env.ENABLED!=='yes' || !env.TURNSTILE_SECRET || !env.SESSION_KEY) fail(503,'disabled')
    const url = new URL(request.url)
    if (!['/','/session'].includes(url.pathname)) fail(404,'path')
    const ip = request.headers.get('CF-Connecting-IP')
    if (!ip || !(await env.PER_IP.limit({key:ip})).success) fail(429,'rate')
    const bearer = request.headers.get('Authorization')?.match(/^Bearer (\S{1,2048})$/)?.[1]
    if (!bearer) fail(401,'session')
    if (url.pathname==='/session') {
      const validation=await json('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
        method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:bearer})
      })
      if (!validation.success || !hostname || validation.hostname!==hostname ||
          validation.action!=='dala_relay') fail(403,'verification')
      headers.set('Content-Type','application/json')
      return respond(JSON.stringify(await session(env,origin,ip)),200)
    }
    const source = target(url.searchParams.get('url'))
    if (!await session(env,origin,ip,bearer)) fail(401,'session')
    const budget = env.BUDGET.get(env.BUDGET.idFromName('global'))
    const reserved = await budget.fetch('https://budget.invalid/')
    if (reserved.status===429) fail(429,'daily')
    if (reserved.status!==204) fail(503,'budget')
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
    return respond(error?.reason==='daily' ? 'Daily relay limit reached. Try again after midnight UTC.' : null,error?.status||502)
  }
}
export default {fetch:relay}
