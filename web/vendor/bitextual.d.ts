export const version: string

export function readerHtml(epub: ArrayBuffer | Uint8Array, options?: {
  resizeImage?: false
  bookId?: string
}): Promise<string>
