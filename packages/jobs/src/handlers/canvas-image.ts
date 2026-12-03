import { createHash } from 'node:crypto'
import sharp, { type OutputInfo } from 'sharp'
import { downloadImage, ImageError, ImageGenerationRefused, ImageModelNotConfigured, type ImageAspect } from '@repo/integrations'
import {
  CANVAS_IMAGE_FALLBACK_SIDE,
  CANVAS_IMAGE_JPEG_MAX_BYTES,
  CANVAS_IMAGE_MAX_PIXELS,
  CANVAS_IMAGE_MAX_SIDE,
  CANVAS_IMAGE_PNG_MAX_BYTES,
} from '../config.js'
import type { CardMediaStore } from '../card-media.js'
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

type Definitive = ImageError['code'] | 'generation_refused' | 'decode_failed' | 'not_configured'

type Encoded = { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number }

type JobRow = { origin: string; origin_detail: string | null; created_by: string | null }

class DecodeFailed extends Error {}

/** Toda leitura passa pelo teto de pixels; `sequentialRead` deixa o libvips ler em fluxo. */
const INPUT = { limitInputPixels: CANVAS_IMAGE_MAX_PIXELS, sequentialRead: true } as const

/** Erro do sharp → código definitivo: passou do teto de pixels é `too_large`, o resto `decode_failed`. */
function sharpError(err: unknown): never {
  if (err instanceof ImageError || err instanceof DecodeFailed) throw err
  const msg = (err as Error)?.message ?? String(err)
  if (/pixel limit/i.test(msg)) throw new ImageError('too_large')
  throw new DecodeFailed(msg)
}

const rawOf = (i: OutputInfo) => ({ width: i.width, height: i.height, channels: i.channels as 1 | 2 | 3 | 4 })

/**
 * Normaliza para o bucket `carousel-photos`. Confere o tamanho pelo cabeçalho (acima de
 * `CANVAS_IMAGE_MAX_PIXELS` → `too_large`, sem decodificar); decodifica uma vez só, já reduzindo (gira
 * pelo EXIF, no máximo 2160 px no lado maior), e decide a transparência nesse buffer reduzido: PNG se
 * tem transparência de verdade (até 10 MB), senão JPEG q88 (até 5 MB; passou, 1600 px q80). Acima do
 * teto mesmo assim → `too_large`. Bytes que o sharp não lê → `decode_failed`.
 * GIF animado usa só o primeiro quadro (padrão do sharp), de propósito: a página é estática.
 */
async function encode(input: Uint8Array): Promise<Encoded> {
  let reduced: { data: Buffer; info: OutputInfo }
  let alpha: boolean
  try {
    const meta = await sharp(input, INPUT).metadata()
    if (!meta.width || !meta.height) throw new DecodeFailed('sem dimensões')
    if (meta.width * meta.height > CANVAS_IMAGE_MAX_PIXELS) throw new ImageError('too_large')
    reduced = await sharp(input, INPUT)
      .rotate()
      .resize({ width: CANVAS_IMAGE_MAX_SIDE, height: CANVAS_IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const ch = reduced.info.channels
    alpha = (ch === 2 || ch === 4) && !(await sharp(reduced.data, { raw: rawOf(reduced.info) }).stats()).isOpaque
  } catch (err) {
    sharpError(err)
  }
  const run = async (side: number, format: 'png' | 'jpeg', quality: number): Promise<Encoded> => {
    try {
      const base = sharp(reduced.data, { raw: rawOf(reduced.info) }).resize({
        width: side,
        height: side,
        fit: 'inside',
        withoutEnlargement: true,
      })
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
      sharpError(err)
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
 * Id da foto derivado do job (formato de UUID v5, sobre SHA-256): o retry acha a foto que a tentativa
 * anterior já gravou e vai direto ligar, sem baixar ou gerar de novo nem duplicar a foto.
 */
export function canvasImagePhotoId(jobId: string): string {
  const h = createHash('sha256').update(`canvas_image:${jobId}`).digest().subarray(0, 16)
  h[6] = (h[6]! & 0x0f) | 0x50
  h[8] = (h[8]! & 0x3f) | 0x80
  const x = h.toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

/** Baixa ou gera, normaliza, sobe e grava a foto pronta. Devolve o código quando a falha é definitiva. */
async function storePhoto(
  deps: JobDeps,
  data: CanvasImageData,
  job: JobRow,
  store: CardMediaStore,
  photoId: string,
): Promise<Definitive | null> {
  const { sql } = deps
  // 1. Bytes.
  let raw: Uint8Array
  try {
    if (data.mode === 'url') raw = (await (deps.images ?? realImages).download(data.url!)).bytes
    else raw = (await deps.ai.generateImage({ prompt: data.prompt!, aspect: data.aspect })).bytes
  } catch (err) {
    if (err instanceof ImageError) return err.code
    if (err instanceof ImageGenerationRefused) return 'generation_refused'
    if (err instanceof ImageModelNotConfigured) return 'not_configured'
    throw err
  }

  // 2. Normaliza.
  let img: Encoded
  try {
    img = await encode(raw)
  } catch (err) {
    if (err instanceof DecodeFailed) {
      console.warn(`canvas_image ${data.jobId}: sharp não leu a imagem`, err.message)
      return 'decode_failed'
    }
    if (err instanceof ImageError) return err.code
    throw err
  }

  // 3. Storage e só então a linha pronta (o caminho é do job: um retry sobrescreve o mesmo objeto).
  const path = `${data.companyId}/${photoId}.${img.mime === 'image/png' ? 'png' : 'jpg'}`
  await store.put(path, img.bytes, img.mime)
  await sql`
    insert into public.carousel_photo (id, company_id, path, width, height, bytes, ready, mime, source, source_url, prompt,
      origin, origin_detail, created_by)
    values (${photoId}, ${data.companyId}, ${path}, ${img.width}, ${img.height}, ${img.bytes.length}, true, ${img.mime},
      ${data.mode === 'url' ? 'url' : 'generated'}, ${data.mode === 'url' ? data.url! : null},
      ${data.mode === 'prompt' ? data.prompt! : null},
      ${job.origin}, ${job.origin_detail}, ${job.created_by})
    on conflict (id) do nothing`
  return null
}

/**
 * Falha definitiva do pedido: tira o `pending` do espaço (como quem pediu) e só então fecha o job. Sem
 * pessoa ou sem o port não há como mexer no doc; o job fecha mesmo assim. Erro ao limpar só vai para o
 * log: o job falhou de qualquer jeito.
 */
export async function clearCanvasImagePending(deps: JobDeps, data: Pick<CanvasImageData, 'companyId' | 'cardId' | 'pageId' | 'pending'>, userId: string | null) {
  if (!userId || !deps.clearCanvasImage) return
  try {
    await deps.clearCanvasImage({ companyId: data.companyId, userId, cardId: data.cardId, pageId: data.pageId, pending: data.pending })
  } catch (err) {
    console.warn(`canvas_image: não deu para tirar o pending do card ${data.cardId}`, (err as Error)?.message ?? err)
  }
}

/**
 * Busca (URL pública) ou gera (Gemini) a imagem de um espaço do Canva, guarda na biblioteca de fotos
 * (`carousel_photo` pronta, `source` `url`|`generated`) e pede ao core para ligá-la ao espaço que
 * esperava por ela. Não ligar (card travado, elemento sumido, pedido substituído) não é erro: o job
 * fecha `succeeded` com o motivo em `error` e a foto fica na biblioteca. Falhas da imagem são
 * definitivas (`failed`, sem lançar); Storage e rede do Gemini lançam (retry do pg-boss). O retry
 * reaproveita a foto já gravada pela tentativa anterior (id derivado do job).
 */
export async function canvasImage(deps: JobDeps, data: CanvasImageData): Promise<void> {
  const { sql } = deps
  const { jobId, companyId } = data
  if (await isCanceled(sql, jobId)) return
  const [job] = await sql<JobRow[]>`
    select origin, origin_detail, created_by from public.job where id = ${jobId} and company_id = ${companyId}`
  if (!job) return
  const fail = async (code: string) => {
    await clearCanvasImagePending(deps, data, job.created_by)
    await failJob(sql, jobId, code)
  }
  const store = deps.carouselPhotos
  const apply = deps.applyCanvasImage
  if (!store || !apply) return fail('not_configured')
  // O core liga a foto como quem pediu; pedido sem pessoa (não deveria existir) não tem como.
  if (!job.created_by) return failJob(sql, jobId, 'no_user')
  if (data.mode === 'url' ? !data.url : !data.prompt) return fail('invalid_args')
  await markJobRunning(sql, jobId)

  const photoId = canvasImagePhotoId(jobId)
  const [stored] = await sql`
    select 1 from public.carousel_photo where id = ${photoId} and company_id = ${companyId} and ready`
  if (!stored) {
    const failed = await storePhoto(deps, data, job, store, photoId)
    if (failed) return fail(failed)
  }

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
