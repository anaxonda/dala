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
let n=0
async function request(env) {
  const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  env.VERIFIER=Buffer.from(await crypto.subtle.exportKey('raw',publicKey)).toString('base64')
  const until=Date.now()+30000
  const data=new TextEncoder().encode([new Date().toISOString().slice(0,10),++n,until,url].join('\n'))
  const sig=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,data)).toString('base64')
  return new Request('https://worker.invalid/?'+new URLSearchParams({url,n,until,sig,proof:'fixture'}),
    {headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.2',Cookie:'never',Authorization:'never'}})
}

test('GET only, origin check, rate limiter, signed permits, verification, redirect and media guards',async t=>{
  const env={PER_IP:{limit:async()=>({success:true})}}
  const old=globalThis.fetch
  t.after(()=>globalThis.fetch=old)
  let reply,valid=true,ip='8.8.8.8',hits=0
  globalThis.fetch=async(address,init)=>{
    const u=new URL(address)
    const h=new Headers(init.headers)
    assert.ok(!h.has('cookie') && !h.has('authorization'))
    assert.equal(init.redirect,'manual')
    if(u.hostname==='challenges.cloudflare.com')return Response.json({success:valid,hostname:'anaxonda.github.io'})
    if(u.hostname==='cloudflare-dns.com')return Response.json({Status:0,Answer:[{data:ip,type:1}]})
    if(u.hostname==='archive.org')return Response.json({archived_snapshots:{closest:{timestamp:'20231201000000',status:'200',available:true}}})
    if(u.hostname==='web.archive.org'){
      assert.equal(address,'https://web.archive.org/web/20231201000000id_/'+url)
      return new Response('archived',{headers:{'Content-Type':'text/html','Set-Cookie':'never'}})
    }
    hits++
    return reply()
  }
  const req=await request(env)
  assert.equal((await relay(new Request(req,{method:'POST'}),env)).status,405)
  assert.equal((await relay(new Request(req,{headers:{Origin:'https://example.org'}}),env)).status,403)
  assert.equal((await relay(req,{...env,PER_IP:{limit:async()=>({success:false})}})).status,429)
  valid=false
  assert.equal((await relay(req,env)).status,403)
  valid=true
  assert.equal((await relay(req,env)).status,403)
  assert.equal(hits,0)
  const run=async()=>relay(await request(env),env)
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
  for(const [type,bytes] of [['text/html',5000001],['image/jpeg',10000001]]){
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
})
