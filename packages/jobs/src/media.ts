import { createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'

/**
 * O servidor recusou a mídia de vez (4xx, exceto 408/429): no Instagram é o
 * link assinado que expirou ou o post que sumiu. Falha definitiva, sem retry.
 * 5xx, 408, 429 e erro de rede são transitórios e lançam `Error` comum.
 */
export class DownloadError extends Error {
  constructor(public status: number) {
    super(`download da mídia recusado: HTTP ${status}`)
    this.name = 'DownloadError'
  }
}

const isDefinitive = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429

const BY_EXTENSION: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
}

/** Content-Type de vídeo ou imagem (sem parâmetros); senão, a extensão do caminho da URL. */
function mimeTypeOf(url: string, contentType: string | null): string {
  const header = contentType?.split(';')[0]?.trim().toLowerCase()
  if (header && /^(video|image)\//.test(header)) return header
  return BY_EXTENSION[extname(new URL(url).pathname).toLowerCase()] ?? 'application/octet-stream'
}

/** Baixa `url` para `dir/name` em streaming. Quem chama cria e apaga `dir`. */
export async function downloadToTemp(
  url: string,
  dir: string,
  name: string,
): Promise<{ path: string; mimeType: string; bytes: number }> {
  const res = await fetch(url)
  if (!res.ok) {
    await res.body?.cancel()
    if (isDefinitive(res.status)) throw new DownloadError(res.status)
    throw new Error(`download da mídia falhou: HTTP ${res.status}`)
  }
  if (!res.body) throw new Error('download da mídia veio sem corpo')

  const path = join(dir, name)
  await pipeline(Readable.fromWeb(res.body as WebReadableStream), createWriteStream(path))
  const { size } = await stat(path)
  return { path, mimeType: mimeTypeOf(url, res.headers.get('content-type')), bytes: size }
}
