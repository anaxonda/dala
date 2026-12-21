const api=(globalThis as any).browser ?? (globalThis as any).chrome
export const hiddenJob=/^(moz|chrome)-extension:$/.test(location.protocol) && new URLSearchParams(location.search).has('hidden')
export async function host(task:string, data:Record<string,unknown>={}) {
  const result=await api.runtime.sendMessage({action:'dala-job',task,...data})
  if(!result || result.error) throw Error(result?.error || 'Dala could not reach the background process.')
  return result.value
}
export function extensionStorage(){
  return api.storage?.local ?? {
    get:(keys:string|string[])=>host('read',{keys}),
    remove:(keys:string)=>host('remove',{keys}),
  }
}
