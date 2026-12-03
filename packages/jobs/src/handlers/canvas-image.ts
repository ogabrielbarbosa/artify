import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { downloadImage, ImageError, ImageGenerationRefused, type ImageAspect } from '@repo/integrations'
import {
  CANVAS_IMAGE_FALLBACK_SIDE,
  CANVAS_IMAGE_JPEG_MAX_BYTES,
  CANVAS_IMAGE_MAX_SIDE,
  CANVAS_IMAGE_PNG_MAX_BYTES,
} from '../config.js'
import type { JobDeps } from '../deps.js'
import { failJob, finishJob, isCanceled, markJobRunning } from '../store/jobs.js'

/** Payload de `canvas_image`: o `CanvasImageRequest` do core + o `jobId`. */
export type CanvasImageData = {
  companyId: string
  jobId: string
  cardId: string
  pageId: string
  elementId: string | null
  target: 'element' | 'background'
  /** Id gravado no doc enquanto a imagem não chega; o core só troca se ainda for ele. */
  pending: string
  mode: 'url' | 'prompt'
  url?: string
  prompt?: string
  aspect: ImageAspect
}

/** O que o core respondeu ao ligar a foto: só `applied` mexeu no doc; o resto deixa a foto na biblioteca. */
export type CanvasImageApplyResult = 'applied' | 'card_locked' | 'element_gone' | 'superseded'

/** Download de imagem, injetável nos testes (padrão: o real do `@repo/integrations`). */
export type ImagesPort = { download: typeof downloadImage }
export const realImages: ImagesPort = { download: downloadImage }

type Definitive = ImageError['code'] | 'generation_refused' | 'decode_failed'

type Encoded = { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number }

class DecodeFailed extends Error {}

/**
 * Normaliza para o bucket `carousel-photos`: gira pelo EXIF, reduz para no máximo 2160 px no lado maior,
 * PNG se tem transparência de verdade (até 10 MB), senão JPEG q88 (até 5 MB; passou, 1600 px q80).
 * Acima do teto mesmo assim → `too_large`. Bytes que o sharp não lê → `decode_failed`.
 */
async function encode(input: Uint8Array): Promise<Encoded> {
  let alpha: boolean
  try {
    const meta = await sharp(input).metadata()
    alpha = !!meta.hasAlpha && !(await sharp(input).stats()).isOpaque
  } catch (err) {
    throw new DecodeFailed((err as Error).message)
  }
  const run = async (side: number, format: 'png' | 'jpeg', quality: number): Promise<Encoded> => {
    try {
      const base = sharp(input).rotate().resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      const out = await (format === 'png' ? base.png({ compressionLevel: 9 }) : base.jpeg({ quality, mozjpeg: true })).toBuffer({
        resolveWithObject: true,
      })
      return {
        bytes: new Uint8Array(out.data),
        mime: format === 'png' ? 'image/png' : 'image/jpeg',
        width: out.info.width,
        height: out.info.height,
      }
    } catch (err) {
      throw new DecodeFailed((err as Error).message)
    }
  }
  const format = alpha ? 'png' : 'jpeg'
  const max = alpha ? CANVAS_IMAGE_PNG_MAX_BYTES : CANVAS_IMAGE_JPEG_MAX_BYTES
  const first = await run(CANVAS_IMAGE_MAX_SIDE, format, 88)
  if (first.bytes.length <= max) return first
  const second = await run(CANVAS_IMAGE_FALLBACK_SIDE, format, 80)
  if (second.bytes.length <= max) return second
  throw new ImageError('too_large')
}

/**
 * Busca (URL pública) ou gera (Gemini) a imagem de um espaço do Canva, guarda na biblioteca de fotos
 * (`carousel_photo` pronta, `source` `url`|`generated`) e pede ao core para ligá-la ao espaço que
 * esperava por ela. Não ligar (card travado, elemento sumido, pedido substituído) não é erro: o job
 * fecha `succeeded` com o motivo em `error` e a foto fica na biblioteca. Falhas da imagem são
 * definitivas (`failed`, sem lançar); Storage e rede do Gemini lançam (retry do pg-boss).
 */
export async function canvasImage(deps: JobDeps, data: CanvasImageData): Promise<void> {
  const { sql } = deps
  const { jobId, companyId } = data
  if (await isCanceled(sql, jobId)) return
  const [job] = await sql<{ origin: string; origin_detail: string | null; created_by: string | null }[]>`
    select origin, origin_detail, created_by from public.job where id = ${jobId} and company_id = ${companyId}`
  if (!job) return
  const store = deps.carouselPhotos
  const apply = deps.applyCanvasImage
  if (!store || !apply) return failJob(sql, jobId, 'not_configured')
  // O core liga a foto como quem pediu; pedido sem pessoa (não deveria existir) não tem como.
  if (!job.created_by) return failJob(sql, jobId, 'no_user')
  if (data.mode === 'url' ? !data.url : !data.prompt) return failJob(sql, jobId, 'invalid_args')
  await markJobRunning(sql, jobId)

  const definitive = (code: Definitive) => failJob(sql, jobId, code)

  // 1. Bytes.
  let raw: Uint8Array
  try {
    if (data.mode === 'url') raw = (await (deps.images ?? realImages).download(data.url!)).bytes
    else raw = (await deps.ai.generateImage({ prompt: data.prompt!, aspect: data.aspect })).bytes
  } catch (err) {
    if (err instanceof ImageError) return definitive(err.code)
    if (err instanceof ImageGenerationRefused) return definitive('generation_refused')
    throw err
  }

  // 2. Normaliza.
  let img: Encoded
  try {
    img = await encode(raw)
  } catch (err) {
    if (err instanceof DecodeFailed) {
      console.warn(`canvas_image ${jobId}: sharp não leu a imagem`, err.message)
      return definitive('decode_failed')
    }
    if (err instanceof ImageError) return definitive(err.code)
    throw err
  }

  // 3. Storage e só então a linha pronta.
  const photoId = randomUUID()
  const path = `${companyId}/${photoId}.${img.mime === 'image/png' ? 'png' : 'jpg'}`
  await store.put(path, img.bytes, img.mime)
  await sql`
    insert into public.carousel_photo (id, company_id, path, width, height, bytes, ready, mime, source, source_url, prompt,
      origin, origin_detail, created_by)
    values (${photoId}, ${companyId}, ${path}, ${img.width}, ${img.height}, ${img.bytes.length}, true, ${img.mime},
      ${data.mode === 'url' ? 'url' : 'generated'}, ${data.mode === 'url' ? data.url! : null},
      ${data.mode === 'prompt' ? data.prompt! : null},
      ${job.origin}, ${job.origin_detail}, ${job.created_by})`

  // 4. Liga ao espaço.
  const result = await apply({
    companyId,
    userId: job.created_by,
    cardId: data.cardId,
    pageId: data.pageId,
    elementId: data.elementId,
    target: data.target,
    pending: data.pending,
    photoId,
  })
  await finishJob(sql, jobId, result === 'applied' ? undefined : result)
}
