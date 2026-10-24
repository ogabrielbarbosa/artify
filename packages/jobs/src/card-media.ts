import { randomUUID } from 'node:crypto'
import type { Sql } from '@repo/db'
import { cardMediaExt } from '@repo/db/publishing'
import type { JobOrigin } from './deps.js'

/**
 * Mídia do card no bucket privado `card-media`, pela API REST do Storage com a
 * service role (só `packages/jobs` e a api, nunca o web nem o MCP). Caminho
 * `<company_id>/<card_id>/<media_id>.<ext>`.
 */
export const CARD_MEDIA_BUCKET = 'card-media'
/** O Storage fixa 2 h para upload assinado. */
export const CARD_MEDIA_UPLOAD_TTL_SECONDS = 7200
/** URL que a Meta busca na publicação. */
export const CARD_MEDIA_FETCH_TTL_SECONDS = 3600

export type CardMediaStore = {
  createUploadUrl(path: string): Promise<{ url: string; token: string; expiresAt: Date }>
  createDownloadUrl(path: string, ttlSeconds: number): Promise<string>
  stat(path: string): Promise<{ bytes: number; mime: string } | null>
  open(path: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array>>
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>
  remove(paths: string[]): Promise<void>
}

export function cardMediaPath(companyId: string, cardId: string, mediaId: string, mime: string): string {
  return `${companyId}/${cardId}/${mediaId}.${cardMediaExt(mime)}`
}

async function fail(what: string, res: Response): Promise<never> {
  const detail = (await res.text().catch(() => '')).slice(0, 200)
  throw new Error(`storage ${what}: HTTP ${res.status} ${detail}`.trim())
}

/** `bucket` troca o bucket (padrão `card-media`; as fotos do carrossel usam `carousel-photos`). */
export function createCardMediaStore(o: { supabaseUrl: string; serviceRoleKey: string; fetch?: typeof fetch; bucket?: string }): CardMediaStore {
  const f = o.fetch ?? fetch
  const base = `${o.supabaseUrl.replace(/\/+$/, '')}/storage/v1`
  const headers = { Authorization: `Bearer ${o.serviceRoleKey}`, apikey: o.serviceRoleKey }
  const bucket = o.bucket ?? CARD_MEDIA_BUCKET
  const obj = (path: string) => `${bucket}/${path}`

  return {
    async createUploadUrl(path) {
      const res = await f(`${base}/object/upload/sign/${obj(path)}`, { method: 'POST', headers })
      if (!res.ok) return fail('upload/sign', res)
      const { url } = (await res.json()) as { url: string }
      const abs = new URL(`${base}${url}`)
      return {
        url: abs.href,
        token: abs.searchParams.get('token') ?? '',
        expiresAt: new Date(Date.now() + CARD_MEDIA_UPLOAD_TTL_SECONDS * 1000),
      }
    },
    async createDownloadUrl(path, ttlSeconds) {
      const res = await f(`${base}/object/sign/${obj(path)}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: ttlSeconds }),
      })
      if (!res.ok) return fail('sign', res)
      const b = (await res.json()) as { signedURL?: string; signedUrl?: string }
      return `${base}${b.signedURL ?? b.signedUrl}`
    },
    async stat(path) {
      const res = await f(`${base}/object/info/${obj(path)}`, { method: 'GET', headers })
      if (res.status === 404 || res.status === 400) {
        await res.body?.cancel()
        return null
      }
      if (!res.ok) return fail('info', res)
      const b = (await res.json()) as {
        size?: number
        content_type?: string
        contentType?: string
        metadata?: { size?: number; mimetype?: string }
      }
      const bytes = Number(b.size ?? b.metadata?.size ?? 0)
      const mime = String(b.content_type ?? b.contentType ?? b.metadata?.mimetype ?? '')
      return { bytes, mime }
    },
    async open(path, range) {
      const res = await f(`${base}/object/authenticated/${obj(path)}`, {
        method: 'GET',
        headers: range ? { ...headers, Range: `bytes=${range.start}-${range.end}` } : headers,
      })
      if (!res.ok || !res.body) return fail('download', res)
      return res.body
    },
    async put(path, bytes, mime) {
      const res = await f(`${base}/object/${obj(path)}`, {
        method: 'POST',
        headers: { ...headers, 'x-upsert': 'true', 'content-type': mime },
        body: bytes as Uint8Array<ArrayBuffer>,
      })
      if (!res.ok) return fail('upload', res)
    },
    async remove(paths) {
      if (paths.length === 0) return
      const res = await f(`${base}/object/${bucket}`, {
        method: 'DELETE',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: paths }),
      })
      if (!res.ok) return fail('remove', res)
    },
  }
}

/**
 * Para E (carrossel desenhado): sobe os bytes e grava a linha já `ready`
 * (conexão privilegiada), no fim da lista de mídia do card.
 */
export async function storeCardMedia(
  deps: { sql: Sql; cardMedia: CardMediaStore },
  a: {
    companyId: string
    cardId: string
    kind: 'video' | 'image' | 'document'
    mime: string
    bytes: Uint8Array
    position: number
    width?: number
    height?: number
    durationSeconds?: number
  } & JobOrigin,
): Promise<{ mediaId: string; path: string }> {
  const mediaId = randomUUID()
  const path = cardMediaPath(a.companyId, a.cardId, mediaId, a.mime)
  await deps.cardMedia.put(path, a.bytes, a.mime)
  await deps.sql`
    insert into public.card_media (id, company_id, card_id, kind, path, mime, bytes, width, height, duration_seconds,
      position, status, origin, origin_detail, created_by)
    values (${mediaId}, ${a.companyId}, ${a.cardId}, ${a.kind}, ${path}, ${a.mime}, ${a.bytes.length},
      ${a.width ?? null}, ${a.height ?? null}, ${a.durationSeconds ?? null}, ${a.position}, 'ready',
      ${a.origin}, ${a.originDetail}, ${a.createdBy})`
  return { mediaId, path }
}
