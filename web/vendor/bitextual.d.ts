export const version: string

export function readerHtml(epub: ArrayBuffer | Uint8Array, options?: {
  resizeImage?: false
}): Promise<string>
