import { hostMatches, meta, parseJson } from './drivers/shared.ts'
import { captionsFromApi, captionsFromPage, captionTrackUrls, isYouTube } from './drivers/youtube.ts'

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
  if(captionsFromPage(document).length) return
  const player=document.querySelector<HTMLVideoElement>('#movie_player video')
  const track=Array.from(player?.textTracks ?? []).find(track=>
    track.mode==='showing' && ['captions','subtitles'].includes(track.kind) && track.cues?.length)
  const cues=Array.from(track?.cues ?? []).flatMap(cue=>
    'text' in cue && typeof cue.text==='string' && cue.text.trim()
      ? [{start:cue.startTime,text:cue.text}] : [])
  if(cues.length){
    const url=new URL('/transcript',source.origin)
    const id=source.searchParams.get('v')
    if(id) url.searchParams.set('v',id)
    responses[url.href]=JSON.stringify(cues)
    return
  }
  const tracks=captionTrackUrls(source,document).filter(track=>track.origin===source.origin)
  for(const url of tracks.slice(0,3)){
    try{
      const text=await (await load(url.href)).text()
      if(captionsFromApi(text).length){
        responses[url.href]=text
        return
      }
    }catch{/* Another public caption track may be available. */}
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
