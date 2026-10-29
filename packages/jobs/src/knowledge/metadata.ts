import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { AI, MediaInput } from '@repo/integrations'
import { KNOWLEDGE_ABSTRACT_MAX_CHARS, KNOWLEDGE_HTML_PROMPT_CHARS } from '../config.js'

export const KNOWLEDGE_METADATA_PROMPT = readFileSync(new URL('./prompts/metadata.md', import.meta.url), 'utf8')

export const KnowledgeMetadataSchema = z.object({
  title: z.string(),
  authors: z.array(z.string()),
  year: z.number().int().nullable(),
  venue: z.string().nullable(),
  doi: z.string().nullable(),
  abstract: z.string().nullable(),
})
export type KnowledgeMetadata = z.infer<typeof KnowledgeMetadataSchema>

/**
 * Metadados do documento pelo Gemini: o PDF vai inteiro como mídia; a página, como texto (metas +
 * começo do texto). Saída limpa: strings vazias viram nulo, ano fora de 1500..2100 vira nulo.
 */
export async function extractMetadata(
  ai: AI,
  input: { kind: 'pdf'; pdfPath: string } | { kind: 'html'; url: string; meta: Record<string, string[]>; text: string },
): Promise<KnowledgeMetadata> {
  const media: MediaInput[] | undefined = input.kind === 'pdf' ? [{ path: input.pdfPath, mimeType: 'application/pdf' }] : undefined
  const text =
    input.kind === 'pdf'
      ? 'Documento em anexo (PDF).'
      : [
          `Página: ${input.url}`,
          'Metadados da página:',
          ...Object.entries(input.meta).map(([k, v]) => `- ${k}: ${v.join(' | ')}`),
          '',
          'Texto da página:',
          input.text.slice(0, KNOWLEDGE_HTML_PROMPT_CHARS),
        ].join('\n')
  const raw = await ai.structured({ schema: KnowledgeMetadataSchema, system: KNOWLEDGE_METADATA_PROMPT, text, ...(media ? { media } : {}) })
  const m = KnowledgeMetadataSchema.parse(raw)
  const blank = (s: string | null) => (s && s.trim() ? s.trim() : null)
  return {
    title: m.title.trim(),
    authors: m.authors.map((a) => a.trim()).filter(Boolean),
    year: m.year !== null && m.year >= 1500 && m.year <= 2100 ? m.year : null,
    venue: blank(m.venue),
    doi: blank(m.doi)?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') ?? null,
    abstract: blank(m.abstract)?.slice(0, KNOWLEDGE_ABSTRACT_MAX_CHARS) ?? null,
  }
}
