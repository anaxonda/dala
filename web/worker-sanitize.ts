import createDOMPurify, { type Config } from "dompurify"

const elements = new Set(
  ("a abbr address article aside b bdi bdo blockquote br caption center cite code col colgroup " +
  "dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i " +
  "img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong sub summary " +
  "sup table tbody td tfoot th thead time tr u ul var wbr").split(" "),
)
const dropSubtree = new Set(
  "base embed iframe math noembed noscript object plaintext script style svg template textarea xmp".split(" "),
)
const attributes = new Set(
  ("alt cite class colspan datetime dir epub:type height href id lang role rowspan scope " +
  "src start title width xml:lang data-dala-image-fallback").split(" "),
)
const xhtml = "http://www.w3.org/1999/xhtml"
const voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "))
const htmlValue = (value: string) =>
  value.replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]!))

// Serialize only text and elements built by the worker’s allowlist. LinkeDOM's
// outerHTML leaves ampersands in attributes, which can change URLs on reparse.
export function serializeWorkerHtml(node: Node): string {
  if (node.nodeType === 3) return htmlValue(node.nodeValue ?? "")
  const children = () => Array.from(node.childNodes, serializeWorkerHtml).join("")
  if (node.nodeType === 11) return children()
  if (node.nodeType !== 1) return ""
  const element = node as Element
  const name = element.localName
  const attrs = Array.from(element.attributes, attr => ` ${attr.name}="${htmlValue(attr.value)}"`).join("")
  return voidTags.has(name) ? `<${name}${attrs}>` : `<${name}${attrs}>${children()}</${name}>`
}

function allowedUrl(attribute: string, value: string): boolean {
  const image = attribute === "src" || attribute === "data-dala-image-fallback"
  if (image && /^data:image\/(?:avif|bmp|gif|jpeg|png|svg\+xml|webp)(?:[;,])/i.test(value)) return true
  try {
    const url = new URL(value, "https://dala.invalid/")
    return url.protocol === "https:" || url.protocol === "http:" ||
      (!image && ["mailto:", "tel:"].includes(url.protocol))
  } catch {
    return false
  }
}

function workerFragment(html: string, config: Config): DocumentFragment {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const fragment = doc.createDocumentFragment()
  const forbiddenTags = new Set(config.FORBID_TAGS ?? [])
  const forbiddenAttrs = new Set(config.FORBID_ATTR ?? [])
  const allowedAttrs = config.ALLOWED_ATTR && new Set(config.ALLOWED_ATTR)
  // DOMPurify relies on native DOM security behavior. Workers copy text and
  // allowlisted XHTML into a fresh fragment instead of purifying a simulated DOM.
  function copy(source: ParentNode, target: ParentNode) {
    for (const node of Array.from(source.childNodes)) {
      if (node.nodeType === 3) {
        target.append(doc.createTextNode(node.nodeValue ?? ""))
        continue
      }
      if (node.nodeType !== 1) continue
      const element = node as Element
      const name = element.localName.toLowerCase()
      if (element.namespaceURI && element.namespaceURI !== xhtml) continue
      if (dropSubtree.has(name)) continue
      if (!elements.has(name) || forbiddenTags.has(name)) {
        copy(element, target)
        continue
      }
      const safe = doc.createElement(name)
      for (const { name: attr, value } of Array.from(element.attributes)) {
        if (!attributes.has(attr) || forbiddenAttrs.has(attr)) continue
        if (allowedAttrs && !allowedAttrs.has(attr)) continue
        if (attr === "href" && name !== "a") continue
        if (["src", "data-dala-image-fallback"].includes(attr) && name !== "img") continue
        if (["href", "cite", "src", "data-dala-image-fallback"].includes(attr) && !allowedUrl(attr, value)) continue
        safe.setAttribute(attr, value)
      }
      copy(element, safe)
      target.append(safe)
    }
  }
  copy(doc.body, fragment)
  return fragment
}

export function sanitizeHtml(html: string, config: Config): string {
  const nativeWindow = globalThis.window
  if (nativeWindow?.document) return createDOMPurify(nativeWindow).sanitize(html, config)
  return serializeWorkerHtml(workerFragment(html, config))
}

export function sanitizeFragment(html: string, config: Config): DocumentFragment {
  const nativeWindow = globalThis.window
  if (nativeWindow?.document) {
    const fragment = createDOMPurify(nativeWindow).sanitize(html, { ...config, RETURN_DOM_FRAGMENT: true })
    if (!fragment) throw new Error("Could not sanitize HTML")
    return fragment
  }
  return workerFragment(html, config)
}
