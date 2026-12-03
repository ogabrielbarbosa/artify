import { DocumentError, fetchPublic } from '../documents/download.js'

export const IMAGE_MAX_BYTES = 15 * 1024 * 1024

export type ImageErrorCode = 'blocked_url' | 'image_unreachable' | 'not_an_image' | 'too_large'

export class ImageError extends Error {
  constructor(
    readonly code: ImageErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'ImageError'
  }
}

type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'

/** Tipo pelos bytes mágicos (o header do servidor não vale). */
export function sniffImage(b: Uint8Array): ImageMime | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (b.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'image/gif'
  return null
}

/** Baixa uma imagem de URL pública (mesma proteção contra SSRF do download de documentos). */
export async function downloadImage(
  url: string,
  o: { maxBytes?: number; fetch?: typeof fetch; lookup?: (h: string) => Promise<string[]> } = {},
): Promise<{ bytes: Uint8Array; mime: ImageMime; finalUrl: string }> {
  let r: Awaited<ReturnType<typeof fetchPublic>>
  try {
    r = await fetchPublic(url, {
      maxBytes: o.maxBytes ?? IMAGE_MAX_BYTES,
      fetch: o.fetch,
      lookup: o.lookup,
      accept: 'image/*,*/*;q=0.5',
    })
  } catch (err) {
    if (err instanceof DocumentError) {
      if (err.code === 'blocked_url') throw new ImageError('blocked_url')
      if (err.code === 'too_large') throw new ImageError('too_large')
      throw new ImageError('image_unreachable', err.message)
    }
    throw new ImageError('image_unreachable', (err as Error).message)
  }
  const mime = sniffImage(r.bytes)
  if (!mime) throw new ImageError('not_an_image')
  return { bytes: r.bytes, mime, finalUrl: r.finalUrl }
}
