import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "playwright"

const { outputFiles: [workerFile] } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL(".", import.meta.url)),
    sourcefile: "worker-media-entry.js",
    contents: `
      import { imageData, imageForPrint, optimizeImage } from "./media.ts"

      async function describe(asset) {
        const bitmap = await createImageBitmap(new Blob([asset.bytes], { type: asset.type }))
        try {
          const canvas = new OffscreenCanvas(1, 1)
          const ctx = canvas.getContext("2d")
          ctx.drawImage(bitmap, Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2), 1, 1, 0, 0, 1, 1)
          const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data
          return { type: asset.type, width: bitmap.width, height: bitmap.height, r, g, b, alpha }
        } finally {
          bitmap.close()
        }
      }

      self.onmessage = async () => {
        try {
          if (typeof document !== "undefined" || typeof window !== "undefined") {
            throw new Error("Expected a dedicated worker without a document")
          }
          const canvas = new OffscreenCanvas(1200, 600)
          const ctx = canvas.getContext("2d")
          ctx.fillStyle = "rgba(210, 40, 90, 0.5)"
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          const url = "https://example.test/page"
          const photos = {}
          let print
          for (const format of ["png", "webp", "jpeg"]) {
            const type = "image/" + format
            const original = await canvas.convertToBlob({ type })
            if (original.type !== type) throw new Error("Worker canvas cannot encode " + type)
            const inline = new FileReaderSync().readAsDataURL(original)
            const src = url + "." + format
            const asset = await imageData(src, { url, images: { [src]: inline } })
            photos[format] = {
              fullIsOriginal: await optimizeImage(asset, { imagePreset: "full" }) === asset,
              balanced: await describe(await optimizeImage(asset, { imagePreset: "balanced" })),
              compact: await describe(await optimizeImage(asset, { imagePreset: "compact", grayscale: true })),
            }
            if (format === "png") print = await describe(await imageForPrint(asset))
          }
          const svg = "data:image/svg+xml," + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg"><script>throw 1</script><path d="M0 0"/></svg>',
          )
          self.postMessage({ photos, print, svgSkipped: await imageData(svg, { url }) === undefined })
        } catch (error) {
          self.postMessage({ error: error.stack || String(error) })
        }
      }
    `,
  },
  bundle: true,
  format: "esm",
  write: false,
})

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
})
try {
  const context = await browser.newContext({ offline: true })
  const origin = "https://worker-media.test/"
  await context.route("**/*", route => route.request().url() === origin
    ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Worker media test</title>" })
    : route.abort())
  const page = await context.newPage()
  await page.goto(origin)
  const result = await page.evaluate(code => {
    const blob = URL.createObjectURL(new Blob([code], { type: "text/javascript" }))
    const worker = new Worker(blob, { type: "module" })
    let timeout
    return new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Worker image test timed out")), 10000)
      worker.onmessage = event => resolve(event.data)
      worker.onerror = event => reject(new Error(event.message || "Worker image test failed"))
      worker.postMessage(null)
    }).finally(() => {
      clearTimeout(timeout)
      worker.terminate()
      URL.revokeObjectURL(blob)
    })
  }, workerFile.text)
  assert.equal(result.error, undefined, result.error)
  assert.equal(result.svgSkipped, true)
  for (const [format, photo] of Object.entries(result.photos)) {
    assert.equal(photo.fullIsOriginal, true)
    assert.deepEqual(
      [photo.balanced.type, photo.balanced.width, photo.balanced.height],
      ["image/" + format, 1000, 500],
    )
    assert.ok(photo.balanced.r > photo.balanced.g + 30)
    assert.deepEqual(
      [photo.compact.type, photo.compact.width, photo.compact.height],
      ["image/webp", 720, 360],
    )
    assert.ok(Math.max(photo.compact.r, photo.compact.g, photo.compact.b) -
      Math.min(photo.compact.r, photo.compact.g, photo.compact.b) <= 3)
    assert.equal(photo.compact.alpha, format === "jpeg" ? 255 : 128)
  }
  assert.deepEqual([result.print.type, result.print.width, result.print.height], ["image/jpeg", 1200, 600])
  assert.equal(result.print.alpha, 255)
  assert.ok(result.print.g > 125, "JPEG conversion composites transparency on white")
  console.log("Dedicated worker media checks passed")
} finally {
  await browser.close()
}
