const frameLimit = 3
const maxFrameLength = 96_000
const seekTimeout = 1_800
const sampling = new WeakSet<HTMLVideoElement>()

export function isYouTube(host: string): boolean {
  return /^(?:[^.]+\.)*youtube(?:-nocookie)?\.com$/.test(host) || host === "youtu.be"
}

export function youtubeVideoId(url: URL): string | undefined {
  if (!isYouTube(url.hostname)) return
  const id = url.hostname === "youtu.be" ? url.pathname.split("/")[1]
    : url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|v|live|shorts)\/([^/]+)/)?.[1]
  return id && /^[\w-]+$/.test(id) ? id : undefined
}

function framePrefix(id: string): string {
  return `https://www.youtube.com/watch?v=${id}#dala-frame=`
}

function validJpeg(data: unknown): data is string {
  return typeof data === "string" && data.length <= maxFrameLength &&
    /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data)
}

export function youtubeFrames(url: string, images?: Record<string, string>) {
  const id = youtubeVideoId(new URL(url))
  if (!id || !images) return []
  const prefix = framePrefix(id)
  return Object.entries(images).flatMap(([src, data]) => {
    if (!src.startsWith(prefix) || !validJpeg(data)) return []
    const timestamp = src.slice(prefix.length)
    return /^\d{1,12}$/.test(timestamp) ? [{ src, data, seconds: Number(timestamp) / 1000 }] : []
  }).sort((a, b) => a.seconds - b.seconds).slice(0, frameLimit)
}

function playerVideo(doc: Document, id: string): HTMLVideoElement | undefined {
  const videos = doc.querySelectorAll<HTMLVideoElement>(
    "#movie_player video, #shorts-container ytd-reel-video-renderer[is-active] video",
  )
  return Array.from(videos).find(video => {
    const watch = video.closest("ytd-watch-flexy[video-id], ytd-reel-video-renderer[video-id]")
    return !video.closest(".ad-showing, .ad-interrupting") &&
      (!watch || watch.getAttribute("video-id") === id) &&
      !video.error && video.videoWidth > 0 && video.videoHeight > 0
  })
}

function snapshot(video: HTMLVideoElement, id: string): [string, string] | undefined {
  if (video.seeking || video.readyState < 2) return
  const canvas = video.ownerDocument.createElement("canvas")
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext("2d")
  if (!context) return
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL("image/jpeg", 0.72)
    if (validJpeg(data)) return [framePrefix(id) + Math.round(video.currentTime * 1000), data]
  } catch {
    // Cross-origin or protected video may disallow reading canvas pixels.
  }
}

function seek(video: HTMLVideoElement, seconds: number, current: () => boolean): Promise<boolean> {
  return new Promise(resolve => {
    function finish(ok: boolean) {
      clearTimeout(timeout)
      for (const event of events) video.removeEventListener(event, onMedia)
      resolve(ok)
    }
    function onMedia() {
      if (!current() || video.error) finish(false)
      else if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - seconds) < 0.15) finish(true)
    }
    const events = ["seeked", "loadeddata", "canplay", "error", "emptied"]
    const timeout = setTimeout(() => finish(false), seekTimeout)
    for (const event of events) video.addEventListener(event, onMedia)
    try {
      video.currentTime = seconds
      onMedia()
    } catch {
      finish(false)
    }
  })
}

// A site bookmarklet takes only the current frame. The extension may sample
// three positions when the user has enabled video thumbnails.
export async function captureYouTubeFrames(doc: Document, periodic = false): Promise<Record<string, string>> {
  const url = doc.location.href
  const id = youtubeVideoId(new URL(url))
  const video = id && playerVideo(doc, id)
  if (!id || !video || sampling.has(video)) return {}
  const original = snapshot(video, id)
  const duration = video.duration
  if (!periodic || !Number.isFinite(duration) || duration <= 0 || video.seeking || video.ended || !original) {
    return original ? Object.fromEntries([original]) : {}
  }
  const position = video.currentTime
  const paused = video.paused
  const source = video.currentSrc
  const sameVideo = () => doc.location.href === url && video.isConnected && video.currentSrc === source
  const active = () => sameVideo() && playerVideo(doc, id) === video
  const frames: [string, string][] = []
  sampling.add(video)
  try {
    if (!paused) video.pause()
    for (const ratio of [0.25, 0.5, 0.75]) {
      if (!active()) break
      const time = duration * ratio
      if (!Array.from({ length: video.seekable.length }, (_, i) => i)
        .some(i => video.seekable.start(i) <= time && time < video.seekable.end(i))) continue
      if (!await seek(video, time, active)) break
      const frame = snapshot(video, id)
      if (frame) frames.push(frame)
    }
  } finally {
    try {
      if (active()) {
        if (video.seeking || Math.abs(video.currentTime - position) >= 0.02) await seek(video, position, active)
        if (active() && paused !== video.paused) {
          if (paused) video.pause()
          else void video.play().catch(() => {})
        }
      }
    } finally {
      sampling.delete(video)
    }
  }
  if (!active()) return {}
  return Object.fromEntries(frames.length ? frames : [original])
}
