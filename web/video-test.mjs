import assert from "node:assert/strict"
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {chromium} from 'playwright'

// Three two-second colour bands make the 25%, 50% and 75% samples unambiguous.
const dir=mkdtempSync(tmpdir()+'/dala-video-')
const file=dir+'/colour.webm'
execFileSync("ffmpeg",["-loglevel","error",...["red","green","blue"].flatMap(color=>
  ["-f","lavfi","-i","color="+color+":size=160x90:rate=10:duration=2"]),
  "-filter_complex","[0:v][1:v][2:v]concat=n=3:v=1:a=0","-c:v","libvpx","-threads","1","-f","webm",file])
const fixture=readFileSync(file)
rmSync(dir,{recursive:true})
const script = (await build({entryPoints:["video.ts"], bundle:true, write:false, format:"iife", globalName:"capture"})).outputFiles[0].text
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium'})
try {
  const page=await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.route("https://www.youtube.com/**", route=>{
    if (route.request().url().endsWith("fixture.webm")) {
      const range=/bytes=(\d+)-(\d+)?/.exec(route.request().headers().range??"")
      if (!range) return route.fulfill({body:fixture,contentType:"video/webm",headers:{"accept-ranges":"bytes"}})
      const start=Number(range[1]), end=Number(range[2]??fixture.length-1)
      return route.fulfill({status:206,body:fixture.subarray(start,end+1),contentType:"video/webm",headers:{"accept-ranges":"bytes","content-range":`bytes ${start}-${end}/${fixture.length}`}})
    }
    return route.fulfill({contentType:"text/html", body:'<div id="movie_player"><video muted src="/fixture.webm"></video></div>'})
  })
  await page.goto("https://www.youtube.com/watch?v=FieldLog001", {waitUntil:"domcontentloaded"})
  await page.addScriptTag({content:script})
  await page.waitForFunction(()=>document.querySelector("video").readyState>=2)
  const result=await page.evaluate(async ()=>{
    const video=document.querySelector("video")
    await new Promise(resolve=>{
      video.addEventListener("seeked",resolve,{once:true})
      video.currentTime=0.7
    })
    video.playbackRate=1.25
    video.volume=0.3
    const passive=Object.keys(await capture.captureYouTubeFrames(document))
    const paused=Object.entries(await capture.captureYouTubeFrames(document,true))
    const pausedState=[video.currentTime,video.paused,video.playbackRate,video.volume,video.muted]
    const colors=await Promise.all(paused.map(async([,url])=>{
      const image=new Image()
      image.src=url
      await image.decode()
      const ctx=document.createElement("canvas").getContext("2d")
      ctx.drawImage(image,0,0)
      return Array.from(ctx.getImageData(20,20,1,1).data).slice(0,3)
    }))
    await video.play()
    const position=video.currentTime
    await capture.captureYouTubeFrames(document,true)
    const playingState=[position,video.currentTime,video.paused]
    document.querySelector("#movie_player").classList.add("ad-showing")
    const ad=Object.keys(await capture.captureYouTubeFrames(document,true))
    video.pause()
    return {passive,paused:paused.map(([key])=>key),pausedState,colors,playingState,ad}
  })
  console.log(result)
  assert.deepEqual(result.passive,["https://www.youtube.com/watch?v=FieldLog001#dala-frame=700"])
  assert.deepEqual(result.paused.map(key=>key.split("=")[2]),["1500","3000","4500"])
  assert.deepEqual(result.pausedState,[0.7,true,1.25,0.3,true])
  assert.deepEqual(result.colors.map(color=>color.indexOf(Math.max(...color))),[0,1,2])
  assert.ok(Math.abs(result.playingState[1]-result.playingState[0])<0.15)
  assert.equal(result.playingState[2],false)
  assert.deepEqual(result.ad,[])
  console.log("All frame capture assertions passed")
  await page.close()
} finally {
  await browser.close()
}
