import createDOMPurify from "dompurify"
import type { Capture, Fetcher } from "./types.ts"

export interface ImageOptions {
  imagePreset?: "compact" | "balanced" | "full"
  noImages?: boolean
  grayscale?: boolean
}

interface ImageAsset {
  type: string
  bytes: Uint8Array<ArrayBuffer>
  extension: string
}

// Both capture paths call this on a clone, before changing the article DOM.
export function prepareMedia(root: ParentNode, url: string, liveRoot?: ParentNode): void {
  function imageUrl(value: string | null | undefined): string | undefined {
    value = value?.trim()
    if (!value || value.startsWith("#")) return
    if (/^data:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml)[;,]/i.test(value)) return value
    try {
      const absolute = new URL(value, url)
      if (/^https?:$/.test(absolute.protocol) && !absolute.username && !absolute.password) return absolute.href
    } catch { /* Invalid media URL. */ }
  }

  function srcsetCandidates(value: string | null) {
    // A URL token can contain commas, e.g. inside a data URI or CDN transform.
    return Array.from((value ?? "").matchAll(/([^\s,][^\s]*)(?:\s+([\d.]+)[wx])?\s*(?:,|$)/g), match => ({
      src: imageUrl(match[1].replace(/,+$/, "")),
      size: Number(match[2] || 1),
    }))
  }

  function pickSrcset(value: string | null): string | undefined {
    let best: { src: string; size: number } | undefined
    for (const { src, size } of srcsetCandidates(value)) {
      if (src && (!best || size > best.size)) best = { src, size }
    }
    return best?.src
  }

  function lazySrcset(source: Element): string | undefined {
    return pickSrcset(source.getAttribute("data-srcset")) ||
      pickSrcset(source.getAttribute("data-lazy-srcset")) ||
      pickSrcset(source.getAttribute("data-original-set"))
  }

  function lazyImage(img: Element): string | undefined {
    return ["data-src", "data-original", "data-lazy-src", "data-url", "data-actualsrc",
      "data-original-src", "data-image-src", "data-hi-res-src", "data-lazyload-src"]
      .map(name => imageUrl(img.getAttribute(name))).find(src => src && !placeholder(src, true))
  }

  function placeholder(src: string | undefined, hasAlternate: boolean): boolean {
    return !src || /(?:placeholder|spacer|transparent|blank|loading)[._/-]/i.test(src) ||
      (hasAlternate && src.startsWith("data:") && src.length < 512)
  }

  const doc = root.ownerDocument ?? root as Document
  const liveNodes = new Map<Element, Element>()
  if (liveRoot) {
    const originals = liveRoot.querySelectorAll("*")
    const copies = root.querySelectorAll("*")
    for (let index = 0; index < copies.length; index++) {
      const node = copies[index]
      if (originals[index]) liveNodes.set(node, originals[index])
    }
  }

  for (const noscript of root.querySelectorAll("noscript")) {
    const container = doc.createElement("template")
    container.innerHTML = noscript.innerHTML
    if (!container.content.firstElementChild && /<\s*(?:img|picture)\b/i.test(container.content.textContent ?? "")) {
      container.innerHTML = container.content.textContent ?? ""
    }
    const fallback = container.content.querySelector("img")
    if (!fallback || container.content.querySelectorAll("img").length !== 1 ||
        container.content.textContent?.trim()) continue
    const previous = noscript.previousElementSibling
    const previousImage = previous?.matches("img") ? previous : previous?.querySelector("img")
    const media = fallback.closest("picture") ?? fallback
    if (!previousImage) {
      noscript.replaceWith(media)
      continue
    }
    const previousMedia = previousImage.closest("picture") ?? previousImage
    const previousUrl = imageUrl(previousImage.getAttribute("src"))
    if (!placeholder(previousUrl, true) || lazyImage(previousImage) || lazySrcset(previousImage) ||
        pickSrcset(previousImage.getAttribute("srcset")) || previousMedia.querySelector("source[srcset], source[data-srcset]")) {
      const backup = lazySrcset(fallback) || pickSrcset(fallback.getAttribute("srcset")) ||
        lazyImage(fallback) || imageUrl(fallback.getAttribute("src"))
      if (backup && !placeholder(backup, true) && !previousImage.hasAttribute("data-dala-image-fallback")) {
        previousImage.setAttribute("data-dala-image-fallback", backup)
      }
      continue
    }
    previousMedia.replaceWith(media)
  }

  for (const svg of root.querySelectorAll("svg")) {
    if (svg.parentElement?.closest("svg")) continue
    // A caption belongs to the figure, not necessarily to every icon inside it.
    if (svg.closest("nav, button, [role='button'], [class~='logo'], [class*='-logo' i], [class^='logo-' i]") ||
        svg.matches("[aria-hidden='true'], .icon, .lucide")) continue
    const label = svg.getAttribute("aria-label") ?? svg.querySelector("title")?.textContent ??
      svg.querySelector("desc")?.textContent
    const live = liveNodes.get(svg)?.getBoundingClientRect()
    const explicitSize = [svg.getAttribute("width"), svg.getAttribute("height")]
    if (explicitSize.every(value => value && /^\d+(?:px)?$/.test(value) && parseInt(value, 10) < 48)) continue
    const viewBox = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number)
    const width = live?.width || parseFloat(svg.getAttribute("width") ?? "") || viewBox?.[2] || 0
    const height = live?.height || parseFloat(svg.getAttribute("height") ?? "") || viewBox?.[3] || 0
    const figure = svg.closest("figure")
    if ((width < 48 || height < 48) && !(figure && (label || figure.querySelector("figcaption")))) continue
    const img = doc.createElement("img")
    img.alt = label?.trim() || ""
    img.setAttribute("src", "data:image/svg+xml," + encodeURIComponent(new window.XMLSerializer().serializeToString(svg)))
    svg.replaceWith(img)
  }

  for (const img of root.querySelectorAll("img")) {
    const live = liveNodes.get(img) as HTMLImageElement | undefined
    const picture = img.closest("picture")
    const pictureSource = Array.from(picture?.querySelectorAll("source") ?? [])
      .filter(source => {
        const media = source.getAttribute("media")
        const type = source.getAttribute("type")
        if (type && !/^image\/(?:jpeg|png|gif|webp|avif|svg\+xml)$/i.test(type)) return false
        return !media || (live && typeof window.matchMedia === "function"
          ? window.matchMedia(media).matches : !/max-width/i.test(media))
      })
      .find(source => lazySrcset(source) || lazyImage(source) || pickSrcset(source.getAttribute("srcset")))
    const ordinarySrcset = (pictureSource ?? img).getAttribute("srcset")
    const responsive = pickSrcset(ordinarySrcset)
    const lazy = (pictureSource ? lazySrcset(pictureSource) || lazyImage(pictureSource) : lazySrcset(img)) || lazyImage(img)
    const rendered = img.classList.contains("wmamapbutton") ? undefined : imageUrl(live?.currentSrc)
    const original = imageUrl(img.getAttribute("src"))
    const alternate = lazy || responsive
    if (!alternate && img.getAttribute("alt") === "" && /^data:image\//i.test(img.getAttribute("src") ?? "") &&
        /(?:^|[-\s])placeholder(?:\s|$)/i.test(img.className)) {
      if (new URL(url).hostname === "blog.cloudflare.com" &&
          img.matches(".pt-portable-image-placeholder,.pt-image-placeholder") &&
          img.parentElement?.querySelector(".pt-portable-image-media,.pt-image-placeholder-media")) {
        // Keep the publisher's inline preview next to its full-size image.
        // The book stylesheet preserves its decorative, non-reading role.
        img.removeAttribute("aria-hidden")
      } else {
        img.remove()
        continue
      }
    }
    // Until the lazy loader runs, currentSrc can still be the img's thumbnail.
    const renderedThumbnail = lazy && rendered && (rendered === original ||
      srcsetCandidates(ordinarySrcset).some(candidate => candidate.src === rendered))
    const src = !placeholder(rendered, Boolean(alternate)) && !renderedThumbnail
      ? rendered : alternate || original || rendered
    if (src) img.setAttribute("src", src)
    else img.removeAttribute("src")
    const fallback = [imageUrl(img.getAttribute("data-dala-image-fallback")), rendered, lazy, responsive, original]
      .find(candidate => candidate && candidate !== src && !placeholder(candidate, true))
    if (fallback) img.setAttribute("data-dala-image-fallback", fallback)
    else img.removeAttribute("data-dala-image-fallback")
    for (const attr of Array.from(img.attributes)) {
      if (attr.name === "srcset" || attr.name === "sizes" || (attr.name === "loading" && attr.value !== "eager") ||
          (attr.name.startsWith("data-") && attr.name !== "data-dala-image-fallback")) img.removeAttribute(attr.name)
    }
    if (picture) picture.replaceWith(img)
  }

  // Parsed snapshots cannot have computed styles. On a live page, avoid
  // walking every paragraph's ancestors until we know it has a background.
  const lazyBackgroundAttributes = ["data-background-image", "data-background", "data-bg", "data-bg-src",
    "data-lazy-background"]
  const explicitBackgrounds = ["[style]", ...lazyBackgroundAttributes.map(name => `[${name}]`)].join(", ")
  const backgrounds = liveRoot
    ? explicitBackgrounds + ", article, article *, main, main *, [role='main'], [role='main'] *, figure, figure *, [role='img']"
    : explicitBackgrounds
  const cssUrls = (value: string | undefined) => Array.from(
    value?.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)'"]+))\s*\)/gi) ?? [],
    match => imageUrl(match[1] || match[2] || match[3]),
  ).filter(src => src && !placeholder(src, true))
  // Visit nested backgrounds first so a parent's copy of the same image is skipped.
  for (const node of Array.from(root.querySelectorAll(backgrounds)).reverse()) {
    if (node.matches("img, script, style, picture, source, input")) continue
    if (node.closest("nav, footer, form, button, svg, [role='toolbar'], .crayon-tools, .crayon-button-icon")) continue
    const header = node.closest("header")
    if (header && !header.closest("main, article, [role='main']")) continue
    const live = liveNodes.get(node)
    const lazy = lazyBackgroundAttributes.map(name => node.getAttribute(name)?.trim()).find(Boolean)
    const inline = (node as HTMLElement).style?.backgroundImage
    const computed = live && window.getComputedStyle(live).backgroundImage
    const declaration = node.getAttribute("style")?.match(/(?:^|;)\s*background(?:-image)?\s*:\s*((?:url\([^)]+\)|[^;])+)/i)?.[1]
    const background = (computed && computed !== "none" && computed) || inline || declaration
    const lazyUrls = lazy && /^[a-z-]+\(/i.test(lazy) ? cssUrls(lazy) :
      [lazy && /[/.]/.test(lazy) ? imageUrl(lazy) : undefined].filter(src => src && !placeholder(src, true))
    const urls = lazyUrls.length ? lazyUrls : cssUrls(background || undefined)
    if (!urls.length) continue
    const images = new Set(Array.from(node.querySelectorAll("img[src]"), image => image.getAttribute("src")))
    const added = doc.createDocumentFragment()
    for (const src of urls) {
      if (!src || images.has(src)) continue
      images.add(src)
      const img = doc.createElement("img")
      img.alt = node.getAttribute("aria-label") || node.getAttribute("title") || ""
      img.setAttribute("src", src)
      added.append(img)
    }
    node.prepend(added)
  }
}

const supported = /^image\/(jpeg|png|gif|webp|avif|svg\+xml)$/

function detectImageType(bytes: Uint8Array): string | undefined {
  const header = String.fromCharCode(...bytes.subarray(0, 32))
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png"
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg"
  if (/^GIF8[79]a/.test(header)) return "image/gif"
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp"
  if (header.slice(4, 8) === "ftyp" && /avif|avis/.test(header.slice(8))) return "image/avif"
  const text = new TextDecoder().decode(bytes.subarray(0, 1024))
  if (/^\s*(?:<\?xml[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return "image/svg+xml"
}

function sanitizeSvg(bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  // The worker parser has no native DOM for DOMPurify to sanitize.
  if (typeof globalThis.document === "undefined") return
  const doc = new globalThis.DOMParser().parseFromString(new TextDecoder().decode(bytes), "image/svg+xml")
  if (doc.documentElement.localName !== "svg" || doc.querySelector("parsererror")) return
  const clean = createDOMPurify(globalThis.window).sanitize(doc.documentElement, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["a", "style", "script", "image", "feImage", "foreignObject", "animate", "set"],
    FORBID_ATTR: ["style", "xml:base"],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  }) as DocumentFragment
  const svg = clean.querySelector("svg")
  if (!svg?.children.length) return
  for (const node of [svg, ...svg.querySelectorAll("*")]) {
    for (const attr of Array.from(node.attributes)) {
      const value = attr.value.trim()
      if (value.includes("\\") || (attr.localName === "href" && !value.startsWith("#")) ||
          (/url\s*\(/i.test(value) && !/^url\(\s*#[\w:.-]+\s*\)$/i.test(value))) {
        node.removeAttributeNode(attr)
      }
    }
  }
  return new TextEncoder().encode(new globalThis.window.XMLSerializer().serializeToString(svg))
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  // Uint8Array.from(string, ...) materializes an array of individual characters.
  // Fill a single typed buffer on browsers without the native decoder.
  if ("fromBase64" in Uint8Array && typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(value)
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function imageCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | undefined {
  if (typeof globalThis.document === "undefined") {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height)
    return
  }
  const canvas = globalThis.document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

function encodeCanvas(
  canvas: HTMLCanvasElement | OffscreenCanvas, type = "image/png", quality?: number,
): Promise<Blob | null> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise(resolve => canvas.toBlob(resolve, type, quality))
}

export async function imageData(src: string, page: Capture, fetcher?: Fetcher): Promise<ImageAsset | undefined> {
  const data = page.images?.[src] ?? src
  let bytes: Uint8Array<ArrayBuffer>
  let type: string | undefined
  const inline = /^data:(image\/[^;,]+)(;base64)?,([\s\S]*)$/i.exec(data)
  if (inline) {
    type = inline[1].toLowerCase()
    if (!supported.test(type) && type !== "image/bmp") return
    bytes = inline[2]
      ? decodeBase64(inline[3])
      : new TextEncoder().encode(decodeURIComponent(inline[3]))
  } else {
    if (!fetcher || !/^https?:\/\//i.test(src)) return
    const response = await fetcher(src)
    if (!response.ok) return
    type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    if (type === "image/jpg" || type === "image/pjpeg") type = "image/jpeg"
    if (type && !supported.test(type) && type !== "application/octet-stream" && type !== "binary/octet-stream") return
    bytes = new Uint8Array(await response.arrayBuffer())
    if (!type || !supported.test(type)) type = detectImageType(bytes)
    if (!type) return
  }
  if (type === "image/svg+xml") {
    const sanitized = sanitizeSvg(bytes)
    if (sanitized?.length) return { type, bytes: sanitized, extension: "svg" }
    return
  }
  if (type === "image/avif" || type === "image/bmp") {
    const image = await createImageBitmap(new Blob([bytes], { type }))
    try {
      const canvas = imageCanvas(image.width, image.height)
      const context = canvas?.getContext("2d")
      if (!canvas || !context) return
      context.drawImage(image, 0, 0)
      const png = await encodeCanvas(canvas)
      if (png?.size) return { type: "image/png", bytes: new Uint8Array(await png.arrayBuffer()), extension: "png" }
    } finally {
      image.close()
    }
    return
  }
  if (bytes.length) return { type, bytes, extension: type.slice(6) }
}

async function rasterize(
  asset: ImageAsset, limit: number, type: string, quality: number, grayscale = false, force = false,
): Promise<ImageAsset> {
  const source = new Blob([asset.bytes], { type: asset.type })
  let bitmap: ImageBitmap | undefined
  let objectUrl: string | undefined
  try {
    let image: CanvasImageSource
    let width: number
    let height: number
    if (asset.type === "image/svg+xml") {
      if (typeof globalThis.document === "undefined") return asset
      objectUrl = URL.createObjectURL(source)
      const img = new Image()
      img.src = objectUrl
      await img.decode()
      image = img
      width = img.naturalWidth
      height = img.naturalHeight
    } else {
      bitmap = await createImageBitmap(source)
      image = bitmap
      width = bitmap.width
      height = bitmap.height
    }
    const scale = Math.min(1, limit / Math.max(width, height))
    if (!force && !grayscale && scale === 1 && type === asset.type) return asset
    const canvas = imageCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
    const context = canvas?.getContext("2d")
    if (!canvas || !context) return asset
    if (type === "image/jpeg") {
      context.fillStyle = "#fff"
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    if (grayscale) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const value = 0.2126 * pixels.data[i] + 0.7152 * pixels.data[i + 1] + 0.0722 * pixels.data[i + 2]
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value
      }
      context.putImageData(pixels, 0, 0)
    }
    const output = await encodeCanvas(canvas, type, quality)
    if (!output?.size) return asset
    if (!force && !grayscale && scale === 1 && output.size >= asset.bytes.length) return asset
    return { type: output.type, extension: output.type.slice(6), bytes: new Uint8Array(await output.arrayBuffer()) }
  } catch {
    // An unsupported decoder or canvas limit should leave the source image usable.
    return asset
  } finally {
    bitmap?.close()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

export async function optimizeImage(asset: ImageAsset, options: ImageOptions): Promise<ImageAsset> {
  const { imagePreset, grayscale } = options
  if ((!imagePreset || imagePreset === "full") && !grayscale) return asset
  if (!grayscale && /^(?:image\/gif|image\/svg\+xml)$/.test(asset.type)) return asset
  const compact = imagePreset === "compact"
  const limit = compact ? 720 : imagePreset === "balanced" ? 1000 : 4096
  // Resizing a photo PNG to 1000 px can still leave several MB in the book.
  // WebP retains transparency. Leave small diagrams and the full preset alone.
  const largePng = imagePreset === "balanced" && asset.type === "image/png" && asset.bytes.length > 192 * 1024
  const type = compact || largePng ? "image/webp" : /^(?:image\/jpeg|image\/webp)$/.test(asset.type) ? asset.type : "image/png"
  return rasterize(asset, limit, type, compact ? 0.5 : 0.65, grayscale)
}

export async function imageForPrint(asset: ImageAsset): Promise<ImageAsset> {
  if (/^(?:image\/jpeg|image\/gif|image\/svg\+xml)$/.test(asset.type)) return asset
  return rasterize(asset, 4096, "image/jpeg", 0.82, false, true)
}
