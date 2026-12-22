export const version: string

export function convert(epub: ArrayBuffer | Uint8Array, options: {
  to: 'footnote'
  resizeImage?: false
}): Promise<Uint8Array>

export function readerHtml(epub: ArrayBuffer | Uint8Array, options?: {
  resizeImage?: false
  bookId?: string
}): Promise<string>
