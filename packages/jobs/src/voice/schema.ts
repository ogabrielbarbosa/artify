import { z } from 'zod'

// Contrato com o Gemini do guia de voz (spec B, "Contrato com o Gemini").

export const VoiceGuidePlatform = z.object({
  platform: z.enum(['instagram', 'linkedin']),
  rhythm: z.string().max(400).describe('Frases curtas ou longas, pausas, velocidade, listas, perguntas.'),
  openings: z.array(z.string().max(200)).max(5).describe('Como a pessoa costuma abrir (padrões, não frases soltas).'),
  closings: z.array(z.string().max(200)).max(5).describe('Como fecha e como chama para a ação.'),
  expressions: z
    .array(z.string().max(80))
    .max(12)
    .describe('Expressões e bordões que ela repete, exatamente como escreve/fala.'),
  vocabulary_use: z.array(z.string().max(40)).max(15).describe('Palavras e termos típicos dela.'),
  vocabulary_avoid: z
    .array(z.string().max(40))
    .max(10)
    .describe('Registro que ela não usa (ex.: formal demais, gírias que nunca aparecem).'),
  examples: z
    .array(z.object({ post_id: z.string(), quote: z.string().max(280) }))
    .max(5)
    .describe('Trechos copiados literalmente dos posts, os que mais soam como ela.'),
})

export const VoiceGuideOutput = z.object({
  summary: z.string().max(400).describe('Duas ou três frases: como essa pessoa soa.'),
  platforms: z.array(VoiceGuidePlatform).min(1).max(2),
})

export type VoiceGuidePlatform = z.infer<typeof VoiceGuidePlatform>
export type VoiceGuideOutput = z.infer<typeof VoiceGuideOutput>
