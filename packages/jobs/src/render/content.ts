import { z } from 'zod'

/**
 * Conteúdo de carrossel/documento, a mesma regra do `core`
 * (`CarouselContent`/`DocumentContent`), que o `jobs` não importa.
 */
const Slides = z.array(z.object({ id: z.string().optional(), title: z.string(), body: z.string(), photo_id: z.string().nullish() })).default([])
export const SlideContent = z.object({
  slides: Slides,
  cta: z.string().nullable().default(null),
  caption: z.string().nullable().default(null),
})
export type SlideContent = z.infer<typeof SlideContent>

/** Formatos que viram slides: carrossel do Instagram e documento do LinkedIn. */
export const renderableFormat = (platform: string, format: string): 'carousel' | 'document' | null =>
  platform === 'instagram' && format === 'carousel' ? 'carousel' : platform === 'linkedin' && format === 'document' ? 'document' : null
