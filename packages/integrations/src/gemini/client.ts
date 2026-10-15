import { readFile, stat } from 'node:fs/promises'
import { createPartFromUri, FileState, GoogleGenAI, type Part } from '@google/genai'
import { z } from 'zod'

export const GEMINI_INLINE_MAX_BYTES = 20 * 1024 * 1024
export const EMBEDDING_DIMENSIONS = 1536

/**
 * `{ path }`: arquivo local (inline até 20 MB, acima disso pela API de arquivos).
 * `{ url }`: repassado ao Gemini como fileData/uri, sem download aqui — só funciona para
 * URLs que o próprio Gemini aceita (ex.: YouTube, URIs da API de arquivos). Para qualquer
 * outra URL, quem chama baixa o arquivo e passa `{ path }`.
 */
export type MediaInput = { path: string; mimeType: string } | { url: string; mimeType: string }

export interface AI {
  structured<T>(args: {
    schema: z.ZodType<T>
    system: string
    text: string
    media?: MediaInput[]
  }): Promise<T>
  /** Vetor de 1536 dimensões. */
  embed(text: string): Promise<number[]>
  readonly analysisModel: string
}

export type GeminiOptions = {
  apiKey: string
  models: { analysis: string; embedding: string }
  /** Só para testes. */
  inlineMaxBytes?: number
  pollIntervalMs?: number
  uploadTimeoutMs?: number
}

export function createGemini(opts: GeminiOptions): AI {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey })
  const inlineMax = opts.inlineMaxBytes ?? GEMINI_INLINE_MAX_BYTES
  const pollMs = opts.pollIntervalMs ?? 2000
  const timeoutMs = opts.uploadTimeoutMs ?? 5 * 60_000

  async function uploadAndWait(path: string, mimeType: string): Promise<Part> {
    let file = await ai.files.upload({ file: path, config: { mimeType } })
    const deadline = Date.now() + timeoutMs
    while (file.state !== FileState.ACTIVE) {
      if (file.state === FileState.FAILED) {
        throw new Error(`Gemini: processamento do arquivo ${file.name} terminou em FAILED`)
      }
      if (Date.now() > deadline) {
        throw new Error(`Gemini: timeout esperando o arquivo ${file.name} ficar ACTIVE`)
      }
      await new Promise((r) => setTimeout(r, pollMs))
      file = await ai.files.get({ name: file.name! })
    }
    return createPartFromUri(file.uri!, file.mimeType ?? mimeType)
  }

  async function mediaPart(m: MediaInput): Promise<Part> {
    if ('url' in m) return createPartFromUri(m.url, m.mimeType)
    const { size } = await stat(m.path)
    if (size > inlineMax) return uploadAndWait(m.path, m.mimeType)
    const data = (await readFile(m.path)).toString('base64')
    return { inlineData: { mimeType: m.mimeType, data } }
  }

  return {
    analysisModel: opts.models.analysis,

    async structured({ schema, system, text, media = [] }) {
      const { $schema: _omit, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>
      const parts: Part[] = [...(await Promise.all(media.map(mediaPart))), { text }]
      const res = await ai.models.generateContent({
        model: opts.models.analysis,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: jsonSchema,
        },
      })
      if (!res.text) throw new Error('Gemini devolveu resposta vazia')
      let json: unknown
      try {
        json = JSON.parse(res.text)
      } catch {
        throw new Error('Gemini devolveu resposta que não é JSON válido')
      }
      const parsed = schema.safeParse(json)
      if (!parsed.success) {
        throw new Error(`Resposta do Gemini fora do schema: ${parsed.error.message}`)
      }
      return parsed.data
    },

    async embed(text) {
      const res = await ai.models.embedContent({
        model: opts.models.embedding,
        contents: text,
        config: { outputDimensionality: EMBEDDING_DIMENSIONS },
      })
      const values = res.embeddings?.[0]?.values
      if (!values || values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Embedding com ${values?.length ?? 0} dimensões; esperado ${EMBEDDING_DIMENSIONS}`,
        )
      }
      return values
    },
  }
}
