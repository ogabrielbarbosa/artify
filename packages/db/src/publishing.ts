/**
 * Regras de publicação compartilhadas por `core`, `jobs` e `web` (subpath
 * `@repo/db/publishing`). Código puro: não importa postgres.js, drizzle nem
 * nada de Node, porque o navegador também usa.
 */

export type PublishPlatform = 'instagram' | 'linkedin'
export type MediaKind = 'video' | 'image' | 'document'
export type MediaRule = Record<MediaKind, [min: number, max: number]>

const none: MediaRule = { video: [0, 0], image: [0, 0], document: [0, 0] }

/** Quanta mídia de cada tipo cada formato aceita. Formato ausente = nenhuma mídia. */
export const CARD_MEDIA_RULES: Record<PublishPlatform, Partial<Record<string, MediaRule>>> = {
  instagram: {
    // Capa do reel = a imagem (opcional).
    reel: { ...none, video: [1, 1], image: [0, 1] },
    carousel: { ...none, image: [2, 20] },
  },
  linkedin: {
    text: none,
    image: { ...none, image: [1, 20] },
    video: { ...none, video: [1, 1] },
    document: { ...none, document: [1, 1] },
  },
}

const MB = 1024 * 1024
/** Limites de arquivo (Supabase Free: 50 MB; vídeo maior é comprimido no navegador). */
export const MEDIA_LIMITS = {
  video: {
    maxBytes: 50 * MB,
    mimes: { instagram: ['video/mp4', 'video/quicktime'], linkedin: ['video/mp4'] },
    igReelSeconds: [3, 900] as [number, number],
  },
  image: { maxBytes: 8 * MB, mimes: { instagram: ['image/jpeg'], linkedin: ['image/jpeg', 'image/png'] } },
  document: { maxBytes: 50 * MB, mimes: { instagram: [] as string[], linkedin: ['application/pdf'] } },
} as const

export const PUBLISH_TEXT_MAX = { instagram: { chars: 2200, hashtags: 30 }, linkedin: { chars: 3000 } } as const

/** Extensão do arquivo no bucket a partir do tipo. */
export function cardMediaExt(mime: string): string {
  switch (mime) {
    case 'video/mp4':
      return 'mp4'
    case 'video/quicktime':
      return 'mov'
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'application/pdf':
      return 'pdf'
    default:
      throw new Error(`tipo de mídia não aceito: ${mime}`)
  }
}

/** Caracteres como a pessoa conta (code points: um emoji é 1). */
export const textLength = (text: string): number => [...text].length

const countHashtags = (text: string) => (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length

const strOf = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/**
 * Texto que vai para a rede. Reel/carrossel/documento/vídeo → `caption`;
 * LinkedIn texto/imagem → `hook`, `body`, `cta` em parágrafos e `hashtags`
 * com `#` no fim.
 */
export function composePublishText(platform: PublishPlatform, format: string, content: Record<string, unknown>): string {
  if (platform === 'linkedin' && (format === 'text' || format === 'image')) {
    const tags = Array.isArray(content.hashtags)
      ? content.hashtags
          .map((h) => strOf(h).replace(/^#+/, ''))
          .filter(Boolean)
          .map((h) => `#${h}`)
          .join(' ')
      : ''
    return [strOf(content.hook), strOf(content.body), strOf(content.cta), tags].filter(Boolean).join('\n\n')
  }
  return strOf(content.caption)
}

const KIND_PT: Record<MediaKind, [string, string]> = {
  video: ['vídeo', 'vídeos'],
  image: ['imagem', 'imagens'],
  document: ['PDF', 'PDFs'],
}
const FORMAT_PT: Record<string, string> = {
  reel: 'o reel',
  carousel: 'o carrossel',
  text: 'o post de texto',
  image: 'o post de imagem',
  video: 'o post de vídeo',
  document: 'o documento',
}

function countProblem(format: string, kind: MediaKind, n: number, [min, max]: [number, number]): string | null {
  if (n >= min && n <= max) return null
  const f = FORMAT_PT[format] ?? 'o card'
  const [one, many] = KIND_PT[kind]
  if (max === 0) return `${f} não leva ${one}`
  if (min === max) return `${f} precisa de ${min} ${min === 1 ? one : many}`
  if (n > max) return `${f} aceita no máximo ${max} ${max === 1 ? one : many}`
  if (min === 0) return null
  return `${f} precisa de ${min} a ${max} ${many}`
}

export type NewMedia = { kind: MediaKind; mime: string; bytes: number; durationSeconds?: number | null }

/** Problema do arquivo em si (tipo, tamanho, duração) para a rede e o formato; `null` se está ok. */
export function mediaFileProblem(platform: PublishPlatform, format: string, m: NewMedia): string | null {
  const limits = MEDIA_LIMITS[m.kind]
  const mimes = limits.mimes[platform] as readonly string[]
  if (!mimes.includes(m.mime)) {
    if (m.kind === 'image' && platform === 'instagram') return 'no Instagram a imagem tem de ser JPEG'
    if (m.kind === 'video' && platform === 'linkedin') return 'no LinkedIn o vídeo tem de ser mp4'
    if (m.kind === 'document') return platform === 'instagram' ? 'o Instagram não aceita PDF' : 'o documento tem de ser PDF'
    return `tipo de arquivo não aceito: ${m.mime}`
  }
  if (m.bytes <= 0) return 'arquivo vazio'
  if (m.bytes > limits.maxBytes) {
    const mb = Math.round(limits.maxBytes / MB)
    return `${KIND_PT[m.kind][0]} acima de ${mb} MB`
  }
  if (platform === 'instagram' && format === 'reel' && m.kind === 'video' && m.durationSeconds != null) {
    const [lo, hi] = MEDIA_LIMITS.video.igReelSeconds
    if (m.durationSeconds < lo || m.durationSeconds > hi) return `o reel tem de ter de ${lo} s a 15 min`
  }
  return null
}

/** O arquivo novo cabe no card (tipo, tamanho, duração e quantidade)? `null` se sim. */
export function mediaRuleProblem(
  platform: PublishPlatform,
  format: string,
  existing: { kind: MediaKind }[],
  next: NewMedia,
): string | null {
  const rule = CARD_MEDIA_RULES[platform][format] ?? none
  const [, max] = rule[next.kind]
  const n = existing.filter((e) => e.kind === next.kind).length + 1
  if (max === 0) return `${FORMAT_PT[format] ?? 'o card'} não leva ${KIND_PT[next.kind][0]}`
  if (n > max) return `${FORMAT_PT[format] ?? 'o card'} aceita no máximo ${max} ${max === 1 ? KIND_PT[next.kind][0] : KIND_PT[next.kind][1]}`
  return mediaFileProblem(platform, format, next)
}

export type PublishMedia = {
  kind: MediaKind
  mime: string
  bytes: number
  durationSeconds: number | null
  status: 'pending' | 'ready'
}
export type PublishableCard = { platform: PublishPlatform; format: string; content: unknown; title: string }

/** O card pode ser publicado? Conta só a mídia `ready`. Problemas e avisos em português. */
export function checkPublishable(
  card: PublishableCard,
  media: PublishMedia[],
  platform: PublishPlatform = card.platform,
): { ok: boolean; problems: string[]; warnings: string[] } {
  const problems: string[] = []
  const warnings: string[] = []
  const rule = CARD_MEDIA_RULES[platform][card.format]
  if (!rule) problems.push(`formato ${card.format} não é publicado no ${platform === 'instagram' ? 'Instagram' : 'LinkedIn'}`)
  const ready = media.filter((m) => m.status === 'ready')
  for (const kind of ['video', 'image', 'document'] as const) {
    const p = countProblem(card.format, kind, ready.filter((m) => m.kind === kind).length, (rule ?? none)[kind])
    if (p) problems.push(p)
  }
  for (const m of ready) {
    const p = mediaFileProblem(platform, card.format, m)
    if (p && !problems.includes(p)) problems.push(p)
  }

  const content = card.content && typeof card.content === 'object' ? (card.content as Record<string, unknown>) : {}
  const text = composePublishText(platform, card.format, content)
  const len = textLength(text)
  if (platform === 'instagram') {
    if (len > PUBLISH_TEXT_MAX.instagram.chars) problems.push('legenda acima de 2 200 caracteres')
    if (countHashtags(text) > PUBLISH_TEXT_MAX.instagram.hashtags) problems.push('mais de 30 hashtags')
    if (len === 0) warnings.push('legenda vazia')
  } else {
    if (len > PUBLISH_TEXT_MAX.linkedin.chars) problems.push('texto acima de 3 000 caracteres')
    if (len === 0) {
      if (card.format === 'text') problems.push('o post de texto precisa de texto')
      else warnings.push('legenda vazia')
    }
  }
  if (platform === 'instagram' && card.format === 'carousel' && ready.length > 0) {
    warnings.push('o carrossel é cortado na proporção da primeira imagem')
  }
  return { ok: problems.length === 0, problems, warnings }
}
