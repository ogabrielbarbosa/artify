import { z } from 'zod'
import type { Platform } from '@repo/db'
import { ActionError } from './deps.js'
import { normalizeSlides, SLIDE_ID } from './slides.js'

/** Slide de carrossel/documento; o `id` (H) o core sempre preenche na escrita. */
const Slide = z.object({ id: z.string().regex(SLIDE_ID, 'id de slide inválido').optional(), title: z.string(), body: z.string(), photo_id: z.string().uuid().nullish() })

// Conteúdo do card por formato. Chaves em snake_case, como no `content` jsonb e
// nas tools do MCP; `.strict()` rejeita chave de outro formato.

export const ReelContent = z
  .object({
    spoken_hook: z.string().nullable().default(null),
    on_screen_hook: z.string().nullable().default(null),
    beats: z.array(z.string()).default([]),
    cta: z.string().nullable().default(null),
    recording_notes: z.string().nullable().default(null),
    /** Legenda do post, pronta para colar ao publicar. */
    caption: z.string().nullable().default(null),
  })
  .strict()
export type ReelContent = z.infer<typeof ReelContent>

export const CarouselContent = z
  .object({
    slides: z.array(Slide).default([]),
    cta: z.string().nullable().default(null),
    caption: z.string().nullable().default(null),
  })
  .strict()
export type CarouselContent = z.infer<typeof CarouselContent>

export const TextContent = z
  .object({
    hook: z.string().nullable().default(null),
    body: z.string().nullable().default(null),
    cta: z.string().nullable().default(null),
    hashtags: z.array(z.string()).default([]),
  })
  .strict()
export type TextContent = z.infer<typeof TextContent>

export const ImageContent = z
  .object({
    hook: z.string().nullable().default(null),
    body: z.string().nullable().default(null),
    cta: z.string().nullable().default(null),
    hashtags: z.array(z.string()).default([]),
    image_brief: z.string().nullable().default(null),
  })
  .strict()
export type ImageContent = z.infer<typeof ImageContent>

export const DocumentContent = z
  .object({
    slides: z.array(Slide).default([]),
    cta: z.string().nullable().default(null),
    caption: z.string().nullable().default(null),
  })
  .strict()
export type DocumentContent = z.infer<typeof DocumentContent>

export type CardFormat = 'reel' | 'carousel' | 'text' | 'image' | 'document' | 'video'

/** Formatos de card aceitos por rede (o banco tem o mesmo check). */
export const CARD_FORMATS: Record<Platform, readonly CardFormat[]> = {
  instagram: ['reel', 'carousel'],
  linkedin: ['text', 'image', 'document', 'video'],
}

/** Formato fora da rede → `invalid_format`. */
export function assertFormat(platform: Platform, format: CardFormat): void {
  if (CARD_FORMATS[platform].includes(format)) return
  throw new ActionError(
    'invalid_format',
    platform === 'linkedin'
      ? 'no LinkedIn os formatos são text, image, document, video'
      : 'no Instagram os formatos são reel, carousel',
  )
}

const CONTENT_SCHEMAS = {
  reel: ReelContent,
  video: ReelContent,
  carousel: CarouselContent,
  document: DocumentContent,
  text: TextContent,
  image: ImageContent,
} as const

export type CardContent = ReelContent | CarouselContent | TextContent | ImageContent | DocumentContent

/** Valida e completa com os defaults; fora do schema → `invalid_content` com o caminho do erro. */
export function parseContent(format: CardFormat, content: unknown): CardContent {
  const parsed = CONTENT_SCHEMAS[format].safeParse(content)
  if (parsed.success) {
    const data = parsed.data
    if ((format === 'carousel' || format === 'document') && 'slides' in data) {
      return { ...data, slides: normalizeSlides(data.slides) } as CardContent
    }
    return data
  }
  const issue = parsed.error.issues[0]
  const path = issue && issue.path.length > 0 ? issue.path.join('.') : '(content)'
  throw new ActionError('invalid_content', issue ? `${path}: ${issue.message}` : undefined)
}
