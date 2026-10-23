import { MEDIA_LIMITS, mediaFileProblem, type MediaKind } from '@repo/db/publishing'
import type { CardFormat, PlatformName } from '../labels'
import { compressVideo, MediaPrepError } from './compress'

export type PreparedMedia = {
  file: File
  kind: MediaKind
  width: number | null
  height: number | null
  durationSeconds: number | null
}

export const JPEG_FAIL_MESSAGE = 'Não deu para converter esta imagem para JPEG; exporte como JPEG e tente de novo'

type Deps = {
  compress?: typeof compressVideo
  toJpeg?: (file: File) => Promise<File>
  /** Lê largura, altura e duração (o jsdom não decodifica mídia). */
  probe?: (file: File, kind: MediaKind) => Promise<{ width: number | null; height: number | null; durationSeconds: number | null }>
}

const kindOf = (file: File): MediaKind | null => {
  const t = file.type || ''
  if (t.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name)) return 'video'
  if (t === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'document'
  if (t.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) return 'image'
  return null
}

/** Imagem → JPEG pelo canvas (qualidade 0.92). Lança se o navegador não decodifica (ex.: HEIC no Chrome). */
export async function toJpegCanvas(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas indisponível')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92))
  if (!blob) throw new Error('toBlob falhou')
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

async function probeBrowser(file: File, kind: MediaKind) {
  const url = URL.createObjectURL(file)
  try {
    if (kind === 'image') {
      const img = new Image()
      img.src = url
      await img.decode()
      return { width: img.naturalWidth, height: img.naturalHeight, durationSeconds: null }
    }
    if (kind === 'video') {
      const v = document.createElement('video')
      v.preload = 'metadata'
      v.src = url
      await new Promise<void>((ok, fail) => {
        v.onloadedmetadata = () => ok()
        v.onerror = () => fail(new Error('vídeo ilegível'))
      })
      return { width: v.videoWidth || null, height: v.videoHeight || null, durationSeconds: Number.isFinite(v.duration) ? v.duration : null }
    }
    return { width: null, height: null, durationSeconds: null }
  } catch {
    return { width: null, height: null, durationSeconds: null }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Deixa o arquivo pronto para o card: imagem não-JPEG num card do Instagram vira
 * JPEG; vídeo acima de 50 MB, ou `.mov` num card do LinkedIn, é comprimido para
 * MP4; depois confere tipo, tamanho e duração. Erro vem como `{ error }` em
 * português, sem chamar a api.
 */
export async function prepareMediaFile(
  file: File,
  target: { platform: PlatformName; format: CardFormat },
  deps: Deps = {},
): Promise<PreparedMedia | { error: string }> {
  const compress = deps.compress ?? compressVideo
  const toJpeg = deps.toJpeg ?? toJpegCanvas
  const probe = deps.probe ?? probeBrowser
  const kind = kindOf(file)
  if (!kind) return { error: 'Tipo de arquivo não aceito' }
  let out = file
  try {
    if (kind === 'image' && target.platform === 'instagram' && file.type !== 'image/jpeg') {
      try {
        out = await toJpeg(file)
      } catch {
        return { error: JPEG_FAIL_MESSAGE }
      }
    }
    if (kind === 'video') {
      const isMov = file.type === 'video/quicktime' || /\.mov$/i.test(file.name)
      if (file.size > MEDIA_LIMITS.video.maxBytes || (target.platform === 'linkedin' && isMov)) {
        out = await compress(file, { maxBytes: MEDIA_LIMITS.video.maxBytes })
      }
    }
  } catch (err) {
    return { error: err instanceof MediaPrepError ? err.message : 'Não deu para preparar o arquivo; tente de novo' }
  }
  const meta = await probe(out, kind)
  const mime = out.type || (kind === 'video' ? 'video/mp4' : kind === 'document' ? 'application/pdf' : 'image/jpeg')
  const problem = mediaFileProblem(target.platform, target.format, { kind, mime, bytes: out.size, durationSeconds: meta.durationSeconds })
  if (problem) return { error: problem.charAt(0).toUpperCase() + problem.slice(1) }
  return { file: out, kind, ...meta }
}
