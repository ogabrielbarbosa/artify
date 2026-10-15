import { z } from 'zod'
import { ActionError } from './deps.js'

// Conteúdo do card por formato. Chaves em snake_case, como no `content` jsonb e
// nas tools do MCP; `.strict()` rejeita chave de outro formato.

export const ReelContent = z
  .object({
    spoken_hook: z.string().nullable().default(null),
    on_screen_hook: z.string().nullable().default(null),
    beats: z.array(z.string()).default([]),
    cta: z.string().nullable().default(null),
    recording_notes: z.string().nullable().default(null),
  })
  .strict()
export type ReelContent = z.infer<typeof ReelContent>

export const CarouselContent = z
  .object({
    slides: z.array(z.object({ title: z.string(), body: z.string() })).default([]),
    cta: z.string().nullable().default(null),
  })
  .strict()
export type CarouselContent = z.infer<typeof CarouselContent>

export type CardFormat = 'reel' | 'carousel'

/** Valida e completa com os defaults; fora do schema → `invalid_content` com o caminho do erro. */
export function parseContent(format: CardFormat, content: unknown): ReelContent | CarouselContent {
  const parsed = (format === 'reel' ? ReelContent : CarouselContent).safeParse(content)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  const path = issue && issue.path.length > 0 ? issue.path.join('.') : '(content)'
  throw new ActionError('invalid_content', issue ? `${path}: ${issue.message}` : undefined)
}
