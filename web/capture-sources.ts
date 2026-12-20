import { hostMatches, meta, parseJson, webUrl } from './drivers/shared.ts'
import { isYouTube } from './drivers/youtube.ts'

type Responses = Record<string,string>
type Load = (url:string)=>Promise<Response>

async function read<T>(url:string, load:Load):Promise<T|undefined> {
  try { return parseJson<T>(await (await load(url)).text()) }
  catch { return }
}

interface Post {
  id?: number|string
  title?: string
  body_html?: string
  publishedBylines?: {name?:string}[]
  publication?: {subdomain?:string}
}

interface Comment {
  name?: string
  user?: {name?:string}
  body?: string
  body_html?: string
  children?: Comment[]
}

function postFields(post:Post):Post {
  return {
    id:post.id, title:post.title, body_html:post.body_html,
    publishedBylines:Array.isArray(post.publishedBylines)?post.publishedBylines.filter(Boolean).map(({name})=>({name})):undefined,
    publication:{subdomain:post.publication?.subdomain},
  }
}

function commentFields(items:Comment[], depth=0):Comment[] {
  if(depth>=40) return []
  return items.filter(Boolean).map(({name,user,body,body_html,children})=>({
    name:name ?? user?.name, body, body_html,
    children:Array.isArray(children)?commentFields(children,depth+1):undefined,
  }))
}

export async function collectSubstack(source:URL,responses:Responses,load:Load) {
  const slug=source.pathname.match(/\/(?:p|in)\/([^/]+)/)?.[1]
  if(!slug) return
  const postId=meta(document,'substack:post_id')
  let initial:Post|undefined
  for(const script of document.scripts){
    const match=script.textContent?.match(/window\._preloads\s*=\s*JSON\.parse\(\s*("(?:[^"\\]|\\[\s\S])*")\s*\)/)
    if(!match) continue
    initial=parseJson<{post?:Post}>(parseJson<string>(match[1]))?.post
    if(initial) break
  }
  if(!postId && !initial?.id && !hostMatches(source.hostname,'substack.com')) return

  const postUrl=new URL('/api/v1/posts/'+slug,source).href
  const post=await read<Post>(postUrl,load) ?? initial
  if(post?.id) responses[postUrl]=JSON.stringify(postFields(post))
  const id=String(post?.id || postId || '')
  if(!/^\d+$/.test(id)) return
  for(const prefix of ['posts','post']){
    let offset=0
    for(let page=0;page<20;page++){
      const url=new URL(`/api/v1/${prefix}/${id}/comments?limit=50&offset=${offset}&sort=new`,source).href
      const result=await read<Comment[]|{comments?:Comment[];has_more?:boolean}>(url,load)
      const comments=Array.isArray(result)?result:result?.comments
      if(!Array.isArray(comments) || !comments.length) break
      responses[url]=JSON.stringify({comments:commentFields(comments),has_more:!Array.isArray(result) && result?.has_more})
      offset+=comments.length
      if(Array.isArray(result) || !result?.has_more) break
    }
    if(offset) return
  }
}

export async function collectYouTube(source:URL,responses:Responses,load:Load) {
  if(!isYouTube(source.hostname)) return
  if(document.querySelector('ytd-transcript-segment-renderer, transcript-segment-view-model')) return
  type Track = {baseUrl?:string;kind?:string}
  type Player = {captions?:{playerCaptionsTracklistRenderer?:{captionTracks?:Track[]}}}
  for(const script of document.scripts){
    const match=script.textContent?.match(/\bytInitialPlayerResponse\s*=\s*(\{[\s\S]*\})\s*;?\s*$/)
    if(!match) continue
    const tracks=parseJson<Player>(match[1])?.captions?.playerCaptionsTracklistRenderer?.captionTracks
    if(!Array.isArray(tracks)) continue
    const selected=tracks.find(track=>track?.kind!=='asr') ?? tracks[0]
    const captions=webUrl(selected?.baseUrl,source.href)
    if(!captions || captions.origin!==source.origin || captions.pathname!=='/api/timedtext') continue
    captions.searchParams.set('fmt','json3')
    try{
      const text=await (await load(captions.href)).text()
      if(text) responses[captions.href]=text
    }catch{/* The rendered transcript or an extension may still be available. */}
    return
  }
}

export async function collectHn(source:URL,responses:Responses,load:Load) {
  if(source.hostname!=='news.ycombinator.com' || source.pathname!=='/item' || document.querySelector('.titleline')) return
  const id=source.searchParams.get('id')
  if(!id || !/^\d+$/.test(id)) return
  type Item = {kids?:number[]}
  const pending=[Number(id)], seen=new Set<number>()
  while(pending.length && seen.size<200){
    const batch=pending.splice(0,Math.min(6,200-seen.size)).filter(item=>!seen.has(item))
    for(const item of batch) seen.add(item)
    await Promise.all(batch.map(async item=>{
      const url=`https://hacker-news.firebaseio.com/v0/item/${item}.json`
      const response=await read<Item>(url,load)
      if(!response) return
      responses[url]=JSON.stringify(response)
      if(Array.isArray(response.kids)) pending.push(...response.kids.filter(Number.isSafeInteger))
    }))
  }
}
