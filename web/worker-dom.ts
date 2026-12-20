import { DOMParser as LinkedomParser } from "linkedom/worker"
import { parse, serialize } from "parse5"

const htmlNamespace = "http://www.w3.org/1999/xhtml"

class WorkerParser {
  parseFromString(source: string, mimeType: DOMParserSupportedType): Document {
    // Normalize omitted head/body tags and the HTML fragment insertion rules
    // before building LinkeDOM's queryable tree for extraction.
    const markup = mimeType === "text/html" ? serialize(parse(source, { scriptingEnabled: false })) : source
    const type = mimeType === "text/html" || mimeType === "image/svg+xml" ? mimeType : "text/xml"
    return new LinkedomParser().parseFromString(markup, type) as unknown as Document
  }
}

const xmlValue = (value: string) =>
  value.replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]!))

function serializeNode(node: Node, inheritedNamespace: string): string {
  if (node.nodeType === 3 || node.nodeType === 4) return xmlValue(node.nodeValue ?? "")
  if (node.nodeType === 9 || node.nodeType === 11) {
    return Array.from(node.childNodes, child => serializeNode(child, inheritedNamespace)).join("")
  }
  if (node.nodeType !== 1) return ""
  const element = node as Element
  const name = element.prefix ? `${element.prefix}:${element.localName}` : element.localName
  const namespace = element.namespaceURI ?? inheritedNamespace
  const attributes = Array.from(element.attributes, attr => ` ${attr.name}="${xmlValue(attr.value)}"`)
  if (namespace !== inheritedNamespace && !element.hasAttribute("xmlns")) {
    attributes.unshift(` xmlns="${xmlValue(namespace)}"`)
  }
  const start = `<${name}${attributes.join("")}`
  if (!element.childNodes.length) return start + "/>"
  const children = Array.from(element.childNodes, child => serializeNode(child, namespace)).join("")
  return `${start}>${children}</${name}>`
}

class WorkerSerializer {
  serializeToString(node: Node): string {
    return serializeNode(node, htmlNamespace)
  }
}

/** Create a private parsing environment for the library's browser worker. */
export function createWorkerDom() {
  const DOMParser: typeof globalThis.DOMParser = WorkerParser
  const XMLSerializer: typeof globalThis.XMLSerializer = WorkerSerializer
  const document = new DOMParser().parseFromString("<!doctype html><html><head></head><body></body></html>", "text/html")
  const window = { document, DOMParser, XMLSerializer } as Window & typeof globalThis
  return { window, document, DOMParser, XMLSerializer }
}
