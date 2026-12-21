import type { Capture, Article } from './types.ts'

export interface Draft {
  id: string
  pages: (Capture & {article?:Article})[]
  fields: Record<string,string|boolean>
  original: boolean
  created: number
  automatic: boolean
}

let opened: Promise<IDBDatabase> | undefined
async function db() {
  return opened ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const r = indexedDB.open('dala-jobs',1)
    r.onupgradeneeded = ()=>{
      r.result.createObjectStore('drafts',{keyPath:'id'})
      r.result.createObjectStore('parts')
    }
    r.onsuccess = ()=>resolve(r.result)
    r.onerror = ()=>reject(r.error)
  })
}

async function transaction<T>(write:boolean, run:(tx:IDBTransaction)=>IDBRequest<T>) {
  const database=await db()
  return new Promise<T>((resolve,reject)=>{
    const tx=database.transaction(['drafts','parts'],write?'readwrite':'readonly')
    const request=run(tx)
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}

export const drafts=():Promise<Draft[]>=>transaction(false,t=>t.objectStore('drafts').getAll())
export const draft=(id:string):Promise<Draft|undefined>=>transaction(false,t=>t.objectStore('drafts').get(id))
export const checkpoint=(data:Draft)=>transaction(true,t=>t.objectStore('drafts').put(data))
export const discard=(id:string)=>transaction(true,t=>{
  t.objectStore('parts').delete(IDBKeyRange.bound([id],[id,[]]))
  return t.objectStore('drafts').delete(id)
})
export const part=<T>(id:string,key:string):Promise<T|undefined>=>transaction(false,t=>t.objectStore('parts').get([id,key]))
export const storePart=(id:string,key:string,data:unknown)=>transaction(true,t=>t.objectStore('parts').put(data,[id,key]))

// Never checkpoint request headers, provider credentials or ephemeral grants.
export function snapshot() {
  const fields: Draft['fields']={}
  for(const el of document.querySelectorAll<HTMLInputElement>('#settings input,#settings select,#settings textarea,#format,#title,#size')){
    if(!el.id || el.type==='password' || ['key','persist','endpoint'].includes(el.id)) continue
    fields[el.id]=el.type==='checkbox'?el.checked:el.value
  }
  return fields
}
export function restore(fields:Draft['fields']){
  for(const [id,value] of Object.entries(fields)){
    const el=document.getElementById(id) as HTMLInputElement|null
    if(!el) continue
    if(typeof value==='boolean') el.checked=value
    else el.value=value
  }
  for(const id of ['format','translation']) document.getElementById(id)?.dispatchEvent(new Event('change',{bubbles:true}))
}

export async function savedImage(id:string, url:string, get:()=>Promise<Response>){
  const key='image:'+url
  const saved=await part<Blob>(id,key)
  if(saved) return new Response(saved,{headers:{'Content-Type':saved.type}})
  const response=await get()
  if(response.ok && response.headers.get('content-type')?.startsWith('image/')){
    const blob=await response.clone().blob()
    if(blob.size<=10_000_000) await storePart(id,key,blob)
  }
  return response
}
