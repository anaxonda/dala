import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicIP, target, relay} from './worker.mjs'

test('rejects local, non-default ports, credentials, and all literal addresses',()=>{
  for(const s of ['file:///tmp','http://127.0.0.1','http://[::1]','http://[::ffff:7f00:1]',
    'http://169.254.169.254','http://0x7f000001','https://a.local','https://name:pass@a.com',
    'http://a.com:8080','https://abc.internal','https://a.workers.dev']){
    assert.throws(()=>target(s))
  }
  for(const ip of ['0.0.0.0','169.254.0.1','192.168.1.1','172.31.1.1','100.64.1.1','10.0.0.1','fc00::2','fe80::1','::1','::ffff:127.0.0.1','2001:db8::1'])assert.equal(publicIP(ip),false)
  assert.ok(publicIP('192.0.66.2') && !publicIP('192.0.0.1') && !publicIP('192.0.2.1'))
  assert.ok(publicIP('2606:4700:4700::1111') && publicIP('8.8.8.8'))
  assert.equal(target('https://example.org:443/#test').href,'https://example.org/')
})

const origin='https://anaxonda.github.io'
const url='https://example.org/test'
const req=(path, auth, ip='192.0.2.2')=>new Request('https://worker.invalid/'+path,{
  headers:{Origin:origin,'CF-Connecting-IP':ip,Cookie:'never',...(auth?{Authorization:'Bearer '+auth}:{})}
})

import {DatabaseSync} from 'node:sqlite'
import {DailyBudget} from './worker.mjs'

function counter() {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(query,...args) {
    const rows = db.prepare(query).all(...args)
    return {toArray:()=>rows}
  }}
  return {db, object:new DailyBudget({storage:{sql}})}
}

test('one persistent daily row, conditional increment and UTC rollover',()=>{
  const {db, object}=counter()
  assert.equal(object.fetch().status,204)
  db.exec('UPDATE budget SET used=19999')
  assert.equal(object.fetch().status,204)
  assert.equal(object.fetch().status,429)
  db.exec("UPDATE budget SET day='2000-01-01'")
  assert.equal(object.fetch().status,204)
  assert.deepEqual(db.prepare('SELECT used FROM budget').all().map(r=>r.used),[1])
  db.close()
})

test('GET only, origin check, rate limiter, signed sessions, verification, redirect and media guards',async t=>{
  const {db,object}=counter()
  t.after(()=>db.close())
  const env={ENABLED:'yes',SESSION_KEY:crypto.randomUUID(),TURNSTILE_SECRET:crypto.randomUUID(),
    BUDGET:{idFromName:name=>name,get:id=>{assert.equal(id,'global');return object}},PER_IP:{limit:async()=>({success:true})}}
  const old=globalThis.fetch
  t.after(()=>globalThis.fetch=old)
  let reply,action='other',hostname='elsewhere.example',valid=false,ip='8.8.8.8',hits=0
  globalThis.fetch=async(address,init)=>{
    const u=new URL(address)
    const h=new Headers(init.headers)
    assert.ok(!h.has('cookie') && !h.has('authorization'))
    assert.equal(init.redirect,'manual')
    if(u.hostname==='challenges.cloudflare.com')return Response.json({success:valid,hostname,action})
    if(u.hostname==='cloudflare-dns.com')return Response.json({Status:0,Answer:[{data:ip,type:1}]})
    if(u.hostname==='archive.org')return Response.json({archived_snapshots:{closest:{timestamp:'20231201000000',status:'200',available:true}}})
    if(u.hostname==='web.archive.org'){
      assert.equal(address,'https://web.archive.org/web/20231201000000id_/'+url)
      return new Response('archived',{headers:{'Content-Type':'text/html','Set-Cookie':'never'}})
    }
    hits++
    return reply()
  }
  const path='?url='+encodeURIComponent(url)
  const base=req(path)
  assert.equal((await relay(new Request(base,{method:'POST'}),env)).status,405)
  assert.equal((await relay(new Request(base,{headers:{Origin:'https://example.org'}}),env)).status,403)
  assert.equal((await relay(base,{...env,PER_IP:{limit:async()=>({success:false})}})).status,429)
  assert.equal((await relay(base,{...env,ENABLED:'no'})).status,503)
  assert.equal((await relay(base,env)).status,401)
  const verify=()=>relay(req('session','fixture'),env)
  assert.equal((await verify()).status,403)
  valid=true
  assert.equal((await verify()).status,403)
  hostname='anaxonda.github.io'
  assert.equal((await verify()).status,403)
  action='dala_relay'
  const {token}=await (await verify()).json()
  assert.ok(token)
  assert.equal((await relay(req(path,token,'192.0.2.3'),env)).status,401)
  assert.equal((await relay(req(path,token.slice(0,-2)),env)).status,401)
  assert.equal(hits,0)
  const run=async()=>relay(req(path,token),env)
  ip='10.1.2.3'
  assert.equal((await run()).status,400)
  assert.equal(hits,0)
  ip='8.8.8.8'
  reply=()=>Response.redirect('http://127.0.0.1/')
  assert.equal((await run()).status,400)
  reply=()=>Response.redirect(url)
  hits=0
  assert.equal((await run()).headers.get('X-Relay-Error'),'redirect')
  assert.equal(hits,6)
  reply=()=>Response.json({a:'no'})
  assert.equal((await run()).status,415)
  // data: only the public comments of a Substack post
  const commentsPath=p=>relay(req('?url='+encodeURIComponent('https://example.com'+p),token),env)
  assert.equal((await commentsPath('/api/v1/post/42/comments?limit=50')).status,200)
  assert.equal((await commentsPath('/api/v1/post/42/comments/more')).status,415)
  assert.equal((await commentsPath('/api/v1/me')).status,415)
  reply=()=>new Response('<html>',{headers:{'Content-Type':'application/pdf'}})
  assert.equal((await run()).status,415)
  reply=()=>new Response('%PDF-1.7',{headers:{'Content-Type':'application/pdf'}})
  const document=await run()
  assert.equal(document.headers.get('Content-Type'),'application/pdf')
  assert.equal(await document.text(),'%PDF-1.7')
  for(const [type,bytes] of [['application/pdf',10000001],['text/html',5000001],['image/jpeg',10000001]]){
    reply=()=>new Response(new Uint8Array(bytes),{headers:{'Content-Type':type}})
    assert.equal((await run()).status,413)
  }
  for(const status of [200,403,429]){
    reply=()=>new Response('<title>Just a moment...</title>',{status,headers:{'Content-Type':'text/html'}})
    const result=await run()
    assert.equal(result.headers.get('X-Relay-Source'),'wayback;20231201000000')
    assert.equal(result.headers.has('Set-Cookie'),false)
    assert.equal(await result.text(),'archived')
  }
  reply=()=>new Response('photo',{headers:{'content-type':'image/png'}})
  assert.equal((await run()).headers.get('X-Relay-Source'),'live')
  db.exec('UPDATE budget SET used=20000')
  const before=hits
  const blocked=await run()
  assert.equal(blocked.status,429)
  assert.equal(blocked.headers.get('X-Relay-Error'),'daily')
  assert.match(await blocked.text(),/midnight UTC/)
  assert.equal(hits,before)
})

test('usage is read-only, public, rate limited and independent of relay enablement', async t => {
  const {db,object}=counter()
  t.after(()=>db.close())
  const day=new Date().toISOString().slice(0,10)
  const endpoint='https://worker.invalid/usage'
  const headers={'CF-Connecting-IP':'192.0.2.1'}
  let calls=0, allowed=true
  const env={ENABLED:'no',
    BUDGET:{idFromName:name=>name,get:id=>{assert.equal(id,'global');return object}},
    PER_IP:{limit:async({key})=>{calls++;assert.equal(key,headers['CF-Connecting-IP']);return {success:allowed}}}}
  async function check(used, extra={}) {
    const before=db.prepare('SELECT * FROM budget').all()
    const response=await relay(new Request(endpoint,{headers:{...headers,...extra}}),env)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('Cache-Control'),'no-store')
    assert.equal(response.headers.has('Access-Control-Allow-Origin'),false)
    assert.deepEqual(await response.json(),{day,used,limit:20000,enabled:env.ENABLED==='yes'})
    assert.deepEqual(db.prepare('SELECT * FROM budget').all(),before)
  }
  await check(0)
  object.fetch()
  await check(1,{Origin:origin})
  env.ENABLED='yes'
  await check(1,{Origin:'https://elsewhere.example'})
  db.exec('UPDATE budget SET used=20000')
  await check(20000)
  db.exec("UPDATE budget SET day='2000-01-01'")
  await check(0)
  allowed=false
  assert.equal((await relay(new Request(endpoint,{headers}),env)).status,429)
  assert.equal(calls,6)
  assert.equal((await relay(new Request(endpoint),env)).status,429)
  for (const method of ['POST','OPTIONS']) {
    const response=await relay(new Request(endpoint,{method,headers}),env)
    assert.equal(response.status,405)
    assert.equal(response.headers.has('Access-Control-Allow-Origin'),false)
  }
  for (const path of ['/','/session','/usage/']) {
    assert.equal((await relay(new Request('https://worker.invalid'+path,{headers}),env)).status,403)
  }
  assert.equal(db.prepare('SELECT used FROM budget').get().used,20000)
})

test('custom deployments require their configured origin and verification hostname', async t => {
  const env = {
    ENABLED:'yes', SESSION_KEY:crypto.randomUUID(), TURNSTILE_SECRET:crypto.randomUUID(),
    ALLOWED_ORIGIN:'https://reader.example.org', TURNSTILE_HOSTNAME:'proof.example.org',
    PER_IP:{limit:async()=>({success:true})},
  }
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  let hostname = 'anaxonda.github.io'
  let verifications = 0
  globalThis.fetch = async address => {
    assert.equal(address, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    verifications++
    return Response.json({success:true, hostname, action:'dala_relay'})
  }
  const request = (path, origin, token = 'proof', init) => new Request('https://worker.invalid/' + path, {
    ...init, headers:{Origin:origin, 'CF-Connecting-IP':'192.0.2.2', Authorization:'Bearer ' + token, ...init?.headers},
  })
  const denied = await relay(request('session', origin), env)
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null)
  assert.equal(verifications, 0)
  const preflight = await relay(request('session', env.ALLOWED_ORIGIN, 'proof', {
    method:'OPTIONS', headers:{'Access-Control-Request-Method':'GET'},
  }), env)
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), env.ALLOWED_ORIGIN)
  const wrongHostname = await relay(request('session', env.ALLOWED_ORIGIN), env)
  assert.equal(wrongHostname.status, 403)
  assert.equal(wrongHostname.headers.get('X-Relay-Error'), 'verification')
  hostname = env.TURNSTILE_HOSTNAME
  const session = await relay(request('session', env.ALLOWED_ORIGIN), env)
  assert.equal(session.status, 200)
  const {token} = await session.json()
  const moved = 'https://other.example.org'
  const path = '?url=' + encodeURIComponent(url)
  const invalidToken = await relay(request(path, moved, token), {...env, ALLOWED_ORIGIN:moved})
  assert.equal(invalidToken.status, 401)
  assert.equal(invalidToken.headers.get('X-Relay-Error'), 'session')
  assert.equal((await relay(request('session', 'null'), {...env, ALLOWED_ORIGIN:'null'})).status, 403)
  assert.equal(verifications, 2)
})
