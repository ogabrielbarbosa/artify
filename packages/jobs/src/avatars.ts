/**
 * Port do Storage para a foto de perfil. Só `packages/jobs` sobe (escritor
 * privilegiado), com a `SUPABASE_SERVICE_ROLE_KEY` da api. Nos testes, um fake.
 */
export type AvatarStore = {
  download(url: string): Promise<{ bytes: Uint8Array; contentType: string }>
  /** Sobe no bucket `avatars` (padrão) ou em outro bucket público, como o `post-thumbs`. */
  put(path: string, bytes: Uint8Array, contentType: string, bucket?: string): Promise<void>
  /** URL pública do objeto (bucket público). */
  publicUrl(bucket: string, path: string): string
  /** E — lê a foto já guardada no bucket público `avatars` (carrossel); qualquer falha → `null`. */
  read(path: string): Promise<Uint8Array | null>
}

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_TIMEOUT_MS = 15_000
export const AVATAR_BUCKET = 'avatars'

/** Os tipos que o bucket `avatars` aceita; qualquer outro vira `image/jpeg`. */
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

const tooBig = () => new Error(`foto de perfil acima de ${AVATAR_MAX_BYTES} bytes (5 MB)`)

async function readCapped(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > AVATAR_MAX_BYTES) {
      await reader.cancel()
      throw tooBig()
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/** Storage do Supabase pela API REST com `fetch` (sem SDK). */
export function createAvatarStore(o: { supabaseUrl: string; serviceRoleKey: string }): AvatarStore {
  const base = o.supabaseUrl.replace(/\/+$/, '')
  return {
    async download(url) {
      const signal = AbortSignal.timeout(AVATAR_TIMEOUT_MS)
      const res = await fetch(url, { signal })
      if (!res.ok) {
        await res.body?.cancel()
        throw new Error(`download da foto falhou: HTTP ${res.status}`)
      }
      if (Number(res.headers.get('content-length')) > AVATAR_MAX_BYTES) {
        await res.body?.cancel()
        throw tooBig()
      }
      const bytes = res.body ? await readCapped(res.body) : new Uint8Array()
      const header = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? ''
      return { bytes, contentType: ALLOWED_TYPES.has(header) ? header : 'image/jpeg' }
    },

    async read(path) {
      try {
        const res = await fetch(`${base}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`, {
          signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS),
        })
        if (!res.ok || !res.body) {
          await res.body?.cancel()
          return null
        }
        return await readCapped(res.body)
      } catch {
        return null
      }
    },

    publicUrl(bucket, path) {
      return `${base}/storage/v1/object/public/${bucket}/${path}`
    },

    async put(path, bytes, contentType, bucket = AVATAR_BUCKET) {
      const res = await fetch(`${base}/storage/v1/object/${bucket}/${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${o.serviceRoleKey}`,
          apikey: o.serviceRoleKey,
          'x-upsert': 'true',
          'content-type': contentType,
        },
        // O tipo do TS para BodyInit exige ArrayBuffer (não SharedArrayBuffer); os bytes vêm do download.
        body: bytes as Uint8Array<ArrayBuffer>,
      })
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw new Error(`upload da foto falhou: HTTP ${res.status} ${detail}`.trim())
      }
    },
  }
}
