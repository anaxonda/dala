export interface Capture {
  url: string
  html?: string
  missing?: number // unavailable images at capture or last conversion
  responses?: Record<string, string>
  images?: Record<string, string> // absolute URL to data URI
}
export type Fetcher = (url: string) => Promise<Response>
export interface Article {
  title: string
  url: string
  html: string // sanitized fragment
  author?: string
}
