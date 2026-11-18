import sharp from 'sharp'
import type { Sql } from '@repo/db'
import type { AvatarStore } from '../avatars.js'

/**
 * Capa do post guardada no nosso Storage (que grava no R2): o link do CDN do
 * Instagram vence em poucos dias. Bucket público `post-thumbs`, caminho
 * `<company_id>/<post_id>.jpg`, lado maior de até 640 px.
 */
export const THUMB_BUCKET = 'post-thumbs'
export const THUMB_URL_MARK = `/storage/v1/object/public/${THUMB_BUCKET}/`
const MAX_SIDE = 640
const CONCURRENCY = 4

export const isStoredThumb = (url: string | null | undefined) => !!url && url.includes(THUMB_URL_MARK)

/** Reduz para JPEG; imagem que o sharp não lê sobe como veio. */
async function shrink(bytes: Uint8Array, contentType: string) {
  try {
    const out = await sharp(bytes).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()
    return { bytes: new Uint8Array(out), contentType: 'image/jpeg' }
  } catch {
    return { bytes, contentType }
  }
}

/**
 * Baixa e guarda a capa dos posts que ainda apontam para o CDN da rede e troca
 * o `thumbnail_url` pelo link nosso. Falha de um post só vai para o log: o post
 * fica com o link de origem e a próxima coleta tenta de novo.
 */
export async function storeThumbnails(
  deps: { sql: Sql; avatars: AvatarStore },
  a: { companyId: string; posts: { postId: string; thumbnailUrl: string | null }[] },
): Promise<void> {
  const todo = a.posts.filter((p) => p.thumbnailUrl && !isStoredThumb(p.thumbnailUrl))
  let next = 0
  const worker = async () => {
    while (next < todo.length) {
      const p = todo[next++]!
      try {
        const got = await deps.avatars.download(p.thumbnailUrl!)
        const img = await shrink(got.bytes, got.contentType)
        const path = `${a.companyId}/${p.postId}.jpg`
        await deps.avatars.put(path, img.bytes, img.contentType, THUMB_BUCKET)
        const url = deps.avatars.publicUrl(THUMB_BUCKET, path)
        await deps.sql`update public.post set thumbnail_url = ${url} where id = ${p.postId} and company_id = ${a.companyId}`
      } catch (err) {
        console.log(`thumbs: capa do post ${p.postId} não guardada: ${(err as Error).message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker))
}
