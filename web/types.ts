export interface Capture {
  pdfUrl?: boolean
  pdf?: Article[]
  via?: "bookmarklet" | "extension" | "paste"
  title?: string
  comments?: number
  url: string
  finalUrl?: string
  relaySource?: "live" | `wayback;${string}`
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
  language?: string
  publicationDate?: string
  siteName?: string
  coverUrl?: string
  tocTitle?: string
  discussionLayout?: "nested" | "siblings"
  discussionHeading?: string
  pageNavigation?: boolean
  titleTranslation?: { text: string; language: string }
  linkedArticle?: { url: string; title?: string; author?: string }
  missingLinkedArticle?: string
}
