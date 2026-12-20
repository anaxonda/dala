import type { Capture, Fetcher } from "../types.ts"
import {
  articleTitle, capturedResponses, decodeEntities, escapeHtml, hostMatches, parseJson,
  plainText, readResponse, webUrl,
} from "./shared.ts"
import type { Extracted } from "./shared.ts"

interface Caption {
  start: number
  text: string
}
interface Json3 {
  events?: { tStartMs?: number; segs?: { utf8?: string }[] }[]
}
interface Player {
  videoDetails?: { author?: string; title?: string }
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: { baseUrl?: string; kind?: string }[]
    }
  }
}

export function isYouTube(host: string): boolean {
  return host === "youtu.be" || hostMatches(host, "youtube.com") || hostMatches(host, "youtube-nocookie.com")
}

function captionsFromApi(body?: string): Caption[] {
  const payload = parseJson<Caption[] | Json3>(body)
  if (Array.isArray(payload)) {
    return payload.filter(row => Number.isFinite(row?.start) && row.start >= 0 && typeof row.text === "string")
  }
  if (Array.isArray(payload?.events)) {
    return payload.events.flatMap(event => Number.isFinite(event?.tStartMs) && Array.isArray(event.segs)
      ? [{ start: event.tStartMs! / 1000, text: event.segs.map(seg => seg?.utf8 ?? "").join("") }]
      : [])
  }
  if (!body) return []
  const document = new DOMParser().parseFromString(body, "text/xml")
  return Array.from(document.querySelectorAll("transcript > text, timedtext > body > p")).flatMap(node => {
    const seconds = node.getAttribute("start")
    const millis = node.getAttribute("t")
    const start = seconds !== null ? Number(seconds) : millis !== null ? Number(millis) / 1000 : NaN
    return Number.isFinite(start) && start >= 0 ? [{ start, text: node.textContent ?? "" }] : []
  })
}

function captionsFromPage(document?: Document): Caption[] {
  const captions: Caption[] = []
  for (const node of document?.querySelectorAll("ytd-transcript-segment-renderer, transcript-segment-view-model") ?? []) {
    const time = plainText(node.querySelector(".segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp"))
    const text = plainText(node.querySelector('.segment-text, span[role="text"]'))
    if (!text || !/^(?:\d+:)?\d{1,3}:\d{2}$/.test(time)) continue
    const start = time.split(":").reduce((total, unit) => total * 60 + Number(unit), 0)
    if (captions.length && start < captions[captions.length - 1].start) return []
    captions.push({ start, text })
  }
  return captions
}

function transcriptHtml(captions: Caption[], id: string): string {
  const paragraphs: string[] = []
  let minute = -1
  let link = ""
  let paragraph = ""
  for (const caption of captions) {
    const text = decodeEntities(caption.text).replace(/\s+/g, " ").trim()
    if (!text) continue
    const seconds = Math.floor(caption.start)
    const nextMinute = Math.floor(seconds / 60)
    if (paragraph && (nextMinute > minute || paragraph.length > 1000 || text.startsWith(">>"))) {
      paragraphs.push(`<p>${link}${paragraph.trim()}</p>`)
      paragraph = ""
      link = ""
    }
    if (nextMinute > minute) {
      minute = nextMinute
      const hours = Math.floor(minute / 60)
      const minutes = String(minute % 60).padStart(hours ? 2 : 1, "0")
      const label = `${hours ? `${hours}:` : ""}${minutes}:${String(seconds % 60).padStart(2, "0")}`
      const url = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&amp;t=${seconds}s`
      link = `<a class="youtube-timestamp" href="${url}">${label}</a> `
    }
    paragraph += `${escapeHtml(text)} `
  }
  if (paragraph) paragraphs.push(`<p>${link}${paragraph.trim()}</p>`)
  return paragraphs.join("")
}

export async function extractYouTube(
  capture: Capture, document: Document | undefined, fetcher?: Fetcher,
): Promise<Extracted | undefined> {
  const source = new URL(capture.url)
  const id = source.hostname === "youtu.be" ? source.pathname.split("/")[1]
    : source.searchParams.get("v") || source.pathname.match(/^\/(?:embed|v|live|shorts)\/([^/]+)/)?.[1]
  if (!id || !/^[\w-]+$/.test(id)) return
  let player: Player | undefined
  for (const script of document?.querySelectorAll("script") ?? []) {
    const match = script.textContent?.match(/\bytInitialPlayerResponse\s*=\s*(\{[\s\S]*\})\s*;?\s*$/)
    if (match) {
      player = parseJson<Player>(match[1])
      if (player) break
    }
  }
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks
  const track = Array.isArray(tracks) ? tracks.find(item => item?.kind !== "asr") ?? tracks[0] : undefined
  const timedText = webUrl(track?.baseUrl, source.href)
  const saved = capturedResponses(capture, url => isYouTube(url.hostname) &&
    (url.pathname === "/api/timedtext" || url.pathname === "/transcript" || url.pathname === "/youtubei/v1/get_transcript") &&
    (url.searchParams.get("v") === id || (!url.searchParams.has("v") && url.origin === source.origin)))
  let captions = saved.map(captionsFromApi).find(rows => rows.length) ?? []
  if (!captions.length && timedText && isYouTube(timedText.hostname) && timedText.pathname === "/api/timedtext") {
    timedText.searchParams.set("fmt", "json3")
    captions = captionsFromApi(await readResponse(capture, timedText.href, fetcher))
  }
  if (!captions.length) captions = captionsFromPage(document)
  const html = transcriptHtml(captions, id)
  if (!html) return
  const title = player?.videoDetails?.title || articleTitle(document) || `YouTube Video ${id}`
  const author = player?.videoDetails?.author ||
    document?.querySelector('link[itemprop="name"], meta[itemprop="author"]')?.getAttribute("content") || "YouTube"
  return { title, author, html: `<div class="transcript-body">${html}</div>` }
}
