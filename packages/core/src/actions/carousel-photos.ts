import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps, type CardMediaPort } from './deps.js'

/** Foto da marca: JPEG de até 5 MB e 4096 px por lado. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
export const PHOTO_MAX_SIDE = 4096

const store = (deps: ActionDeps): CardMediaPort => {
  if (!deps.photos) throw new ActionError('not_configured', 'Storage das fotos')
  return deps.photos
}

const dim = (n: unknown, k: string) => {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > PHOTO_MAX_SIDE) {
    throw new ActionError('invalid_args', `${k}: inteiro de 1 a ${PHOTO_MAX_SIDE}`)
  }
}

export async function listCarouselPhotosTx(
  tx: Tx,
  companyId: string,
): Promise<{ id: string; width: number; height: number; path: string }[]> {
  return tx
    .select({
      id: schema.carouselPhoto.id,
      width: schema.carouselPhoto.width,
      height: schema.carouselPhoto.height,
      path: schema.carouselPhoto.path,
    })
    .from(schema.carouselPhoto)
    .where(and(eq(schema.carouselPhoto.companyId, companyId), eq(schema.carouselPhoto.ready, true)))
    .orderBy(asc(schema.carouselPhoto.createdAt))
}

/** Cria a linha e devolve a URL assinada para o navegador enviar o JPEG. */
export async function createCarouselPhoto(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { bytes: number; width: number; height: number },
): Promise<{ photoId: string; uploadUrl: string; path: string }> {
  const port = store(deps)
  if (typeof a.bytes !== 'number' || !Number.isInteger(a.bytes) || a.bytes < 1 || a.bytes > PHOTO_MAX_BYTES) {
    throw new ActionError('invalid_args', 'bytes: até 5 MB')
  }
  dim(a.width, 'width')
  dim(a.height, 'height')
  const id = randomUUID()
  const path = `${ctx.companyId}/${id}.jpg`
  await withUser(deps.sql, ctx.userId, (tx) =>
    tx.insert(schema.carouselPhoto).values({
      id,
      companyId: ctx.companyId,
      path,
      width: a.width,
      height: a.height,
      bytes: a.bytes,
      ...originOf(ctx),
    }),
  )
  let up: Awaited<ReturnType<CardMediaPort['createUploadUrl']>>
  try {
    up = await port.createUploadUrl(path)
  } catch (err) {
    await withUser(deps.sql, ctx.userId, (tx) => tx.delete(schema.carouselPhoto).where(eq(schema.carouselPhoto.id, id)))
    throw err
  }
  return { photoId: id, uploadUrl: up.url, path }
}

async function findPhoto(tx: Tx, ctx: RequestContext, photoId: string) {
  if (!isUuid(photoId)) throw new ActionError('not_found')
  const [row] = await tx
    .select()
    .from(schema.carouselPhoto)
    .where(and(eq(schema.carouselPhoto.id, photoId), eq(schema.carouselPhoto.companyId, ctx.companyId)))
  if (!row) throw new ActionError('not_found')
  return row
}

/** Confere o objeto no Storage e marca a foto como pronta: ausente → `not_found`; não é JPEG ou passa de 5 MB → apaga tudo e `invalid_content`. */
export async function completeCarouselPhoto(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { photoId: string },
): Promise<{ id: string }> {
  const port = store(deps)
  const row = await withUser(deps.sql, ctx.userId, (tx) => findPhoto(tx, ctx, a.photoId))
  const stat = await port.stat(row.path)
  if (!stat) throw new ActionError('not_found', 'o arquivo não chegou ao Storage; envie de novo')
  if (stat.mime !== 'image/jpeg' || stat.bytes > PHOTO_MAX_BYTES) {
    await withUser(deps.sql, ctx.userId, (tx) => tx.delete(schema.carouselPhoto).where(eq(schema.carouselPhoto.id, row.id)))
    await port.remove([row.path])
    throw new ActionError('invalid_content', 'a foto precisa ser JPEG de até 5 MB')
  }
  await withUser(deps.sql, ctx.userId, (tx) =>
    tx.update(schema.carouselPhoto).set({ ready: true, bytes: stat.bytes }).where(eq(schema.carouselPhoto.id, row.id)),
  )
  return { id: row.id }
}

/** Apaga a linha e o objeto; slides que ainda citam o id seguem como estão (o desenho tolera foto ausente). */
export async function deleteCarouselPhoto(deps: ActionDeps, ctx: RequestContext, a: { photoId: string }): Promise<void> {
  const port = store(deps)
  const row = await withUser(deps.sql, ctx.userId, async (tx) => {
    const r = await findPhoto(tx, ctx, a.photoId)
    await tx.delete(schema.carouselPhoto).where(eq(schema.carouselPhoto.id, r.id))
    return r
  })
  await port.remove([row.path])
}
