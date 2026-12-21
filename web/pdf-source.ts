export function isPdfUrl(address: string): boolean {
  try {
    const url = new URL(address)
    return /^https?:$/.test(url.protocol) && !url.username && !url.password && /\.pdf$/i.test(decodeURIComponent(url.pathname))
  } catch {
    return false
  }
}

// Also serialized into the bookmark and injected into tabs opened before an
// extension update. Keep it self-contained, and prefer an article over a PDF
// embedded alongside its prose.
export function pdfDocumentUrl(doc: Document = document, address: string = location.href): string | undefined {
  function web(value: string) {
    try {
      const url = new URL(value, address)
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url
    } catch { /* A browser-internal or malformed viewer URI is not fetchable. */ }
  }
  const current = web(address)
  if (!current) return
  const hasPdfPath = (url: URL) => {
    try { return /\.pdf$/i.test(decodeURIComponent(url.pathname)) }
    catch { return false }
  }
  const mime = (value: string | null | undefined) => value?.split(";")[0]?.trim().toLowerCase() === "application/pdf"
  if (mime(doc.contentType)) return current.href
  if (doc.body && !doc.body.textContent?.trim()) {
    const candidates = doc.body.querySelectorAll("embed, object, iframe")
    if (candidates.length === 1) {
      const element = candidates[0]
      const raw = element.getAttribute(element.localName === "object" ? "data" : "src")
      const target = raw ? web(raw) : undefined
      if (target && (mime(element.getAttribute("type")) || hasPdfPath(target))) return target.href
      if (!target && element.localName === "embed" && mime(element.getAttribute("type"))) return current.href
    }
  }
  // An HTTP PDF path can still serve an HTML error page. The engine checks
  // the response MIME before importing the document.
  if (hasPdfPath(current)) return current.href
}
