// Adapted from bitextual-epub packages/web/src/store.ts (see vendor/README.md).
// The queue is keyed by URL so two bookmarklet tabs cannot overwrite each other.
import type { Capture } from './types.ts'
import type { TranslationDisplay } from './translate.ts'
export interface Book {id:string, title:string, bytes:ArrayBuffer, display?:TranslationDisplay}
interface Stores {queue: Capture; books: Book}
let opened:Promise<IDBDatabase> | undefined
function database() {
  return opened ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const r = indexedDB.open('dala',1)
    r.onupgradeneeded = ()=>{
      r.result.createObjectStore('queue',{keyPath:'url'})
      r.result.createObjectStore('books',{keyPath:'id'})
    }
    r.onsuccess = ()=>resolve(r.result)
    r.onerror = ()=>reject(r.error)
  })
}

export async function records<K extends keyof Stores>(name:K, change?:Stores[K]|string):Promise<Stores[K][]> {
  const db = await database()
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(name, change ? 'readwrite' : 'readonly')
    const store = tx.objectStore(name)
    if (typeof change==='string') store.delete(change)
    else if (change) store.put(change)
    const result = change ? undefined : store.getAll()
    tx.oncomplete = ()=>resolve(result?.result ?? [])
    tx.onabort = ()=>reject(tx.error)
  })
}

export async function updateQueue(remove:string[], put:Capture[]) {
  if(!remove.length && !put.length) return
  const db=await database()
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('queue','readwrite')
    const store=tx.objectStore('queue')
    for(const url of remove) store.delete(url)
    for(const page of put) store.put(page)
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}
