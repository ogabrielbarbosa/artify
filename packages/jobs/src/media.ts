import { createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { DOWNLOAD_MAX_BYTES, DOWNLOAD_TIMEOUT_MS } from './config.js'

/**
 * O servidor recusou a mídia de vez (4xx, exceto 408/429): no Instagram é o
 * link assinado que expirou ou o post que sumiu. Falha definitiva, sem retry.
 * Mídia acima de `DOWNLOAD_MAX_BYTES` também é definitiva, com status 413.
 * 5xx, 408, 429, erro de rede e timeout são transitórios e lançam `Error` comum.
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

/** Conta os bytes do corpo e aborta com `DownloadError(413)` ao passar de `max`. */
function sizeLimit(max: number): Transform {
  let total = 0
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      total += chunk.length
      if (total > max) done(new DownloadError(413))
      else done(null, chunk)
    },
  })
}

/**
 * Baixa `url` para `dir/name` em streaming. Quem chama cria e apaga `dir`.
 * Sem `opts` valem os limites de config.ts; `maxBytes` vem de `JobDeps.downloadMaxBytes`.
 */
export async function downloadToTemp(
  url: string,
  dir: string,
  name: string,
  opts: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<{ path: string; mimeType: string; bytes: number }> {
  const timeoutMs = opts.timeoutMs ?? DOWNLOAD_TIMEOUT_MS
  const maxBytes = opts.maxBytes ?? DOWNLOAD_MAX_BYTES
  // O mesmo sinal cobre a conexão e a leitura do corpo.
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const res = await fetch(url, { signal })
    if (!res.ok) {
      await res.body?.cancel()
      if (isDefinitive(res.status)) throw new DownloadError(res.status)
      throw new Error(`download da mídia falhou: HTTP ${res.status}`)
    }
    if (!res.body) throw new Error('download da mídia veio sem corpo')
    const declared = Number(res.headers.get('content-length'))
    if (declared > maxBytes) {
      await res.body.cancel()
      throw new DownloadError(413)
    }

    const path = join(dir, name)
    await pipeline(Readable.fromWeb(res.body as WebReadableStream), sizeLimit(maxBytes), createWriteStream(path))
    const { size } = await stat(path)
    return { path, mimeType: mimeTypeOf(url, res.headers.get('content-type')), bytes: size }
  } catch (err) {
    if (signal.aborted && !(err instanceof DownloadError)) {
      throw new Error(`download da mídia estourou o timeout de ${timeoutMs} ms`, { cause: err })
    }
    throw err
  }
}
