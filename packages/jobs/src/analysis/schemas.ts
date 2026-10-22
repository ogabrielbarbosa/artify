import { z } from 'zod'

// Saída estruturada pedida ao Gemini. Os nomes batem com as colunas de
// `post_analysis`; os prompts (prompts/*.md) descrevem cada campo.

const text = () => z.string().nullable()

const evaluation = {
  content_type: text(),
  hook_score: z.number().nullable(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
}

export const ReelAnalysis = z.object({
  transcript: z.string(),
  spoken_hook: text(),
  hook_framework: text(),
  hook_structure: text(),
  text_hook: text(),
  visual_hook_graphic: text(),
  visual_hook_movement: text(),
  visual_hook_layout: text(),
  visual_format: text(),
  audio_hook_structure: text(),
  audio_hook_specifics: text(),
  topic: text(),
  topic_summary: text(),
  content_structure: text(),
  cta: text(),
  ...evaluation,
  words_per_minute: z.number().nullable(),
  cuts_first_10s: z.number().nullable(),
  energy: text(),
})
export type ReelAnalysis = z.infer<typeof ReelAnalysis>

export const Slide = z.object({ index: z.number(), text: z.string(), role: z.string() })

export const SlidesAnalysis = z.object({
  slides: z.array(Slide),
  hook_framework: text(),
  hook_structure: text(),
  text_hook: text(),
  topic: text(),
  topic_summary: text(),
  content_structure: text(),
  cta: text(),
  ...evaluation,
})
export type SlidesAnalysis = z.infer<typeof SlidesAnalysis>

export const TextAnalysis = z.object({
  text_hook: text(),
  hook_framework: text(),
  hook_structure: text(),
  topic: text(),
  topic_summary: text(),
  content_structure: text(),
  cta: text(),
  ...evaluation,
})
export type TextAnalysis = z.infer<typeof TextAnalysis>
