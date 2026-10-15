import { readFile, stat } from 'node:fs/promises'
import { createPartFromUri, FileState, GoogleGenAI, type Part } from '@google/genai'
import { z } from 'zod'

/**
 * Teto da requisição com mídia inline (base64 + texto + system + schema). A doc
 * do Gemini diverge: https://ai.google.dev/gemini-api/docs/file-input-methods
 * fala em 100 MB por requisição, mas
 * https://ai.google.dev/gemini-api/docs/video-understanding manda usar a API de
 * arquivos quando o tamanho total da requisição passa de 20 MB (consultado em
 * 2026-10-14). Vale o menor, com folga: 18 MB.
 */
export const GEMINI_INLINE_MAX_REQUEST_BYTES = 18 * 1024 * 1024
export const EMBEDDING_DIMENSIONS = 1536

/** Tamanho em base64 de `bytes` crus (4 a cada 3, arredondado para cima). */
const base64Size = (bytes: number) => Math.ceil(bytes / 3) * 4

/**
 * `{ path }`: arquivo local. Vão todos inline se a requisição inteira couber em
 * `GEMINI_INLINE_MAX_REQUEST_BYTES`; senão, todos pela API de arquivos.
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
  /** Só para testes: teto da requisição inline (padrão `GEMINI_INLINE_MAX_REQUEST_BYTES`). */
  inlineMaxBytes?: number
  pollIntervalMs?: number
  uploadTimeoutMs?: number
}

export function createGemini(opts: GeminiOptions): AI {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey })
  const inlineMax = opts.inlineMaxBytes ?? GEMINI_INLINE_MAX_REQUEST_BYTES
  const pollMs = opts.pollIntervalMs ?? 2000
  const timeoutMs = opts.uploadTimeoutMs ?? 5 * 60_000

  /** `uploaded` recebe o nome assim que o upload volta, para ser apagado mesmo se a espera falhar. */
  async function uploadAndWait(path: string, mimeType: string, uploaded: string[]): Promise<Part> {
    let file = await ai.files.upload({ file: path, config: { mimeType } })
    if (file.name) uploaded.push(file.name)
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

  async function mediaPart(m: MediaInput, inline: boolean, uploaded: string[]): Promise<Part> {
    if ('url' in m) return createPartFromUri(m.url, m.mimeType)
    if (!inline) return uploadAndWait(m.path, m.mimeType, uploaded)
    const data = (await readFile(m.path)).toString('base64')
    return { inlineData: { mimeType: m.mimeType, data } }
  }

  /** Melhor esforço: o Gemini expira o arquivo em 48 h de qualquer jeito, então falha só é registrada. */
  async function deleteUploaded(names: string[]): Promise<void> {
    await Promise.all(
      names.map(async (name) => {
        try {
          await ai.files.delete({ name })
        } catch (err) {
          console.warn(`Gemini: não consegui apagar o arquivo ${name}`, err)
        }
      }),
    )
  }

  return {
    analysisModel: opts.models.analysis,

    async structured({ schema, system, text, media = [] }) {
      const { $schema: _omit, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>
      const uploaded: string[] = []
      const sizes = await Promise.all(media.map(async (m) => ('path' in m ? (await stat(m.path)).size : 0)))
      const requestBytes =
        sizes.reduce((sum, size) => sum + base64Size(size), 0) +
        Buffer.byteLength(text) +
        Buffer.byteLength(system) +
        Buffer.byteLength(JSON.stringify(jsonSchema))
      const inline = requestBytes <= inlineMax
      let res: Awaited<ReturnType<typeof ai.models.generateContent>>
      try {
        // allSettled: se um upload falha, espera os outros terminarem para apagar todos no finally.
        const settled = await Promise.allSettled(media.map((m) => mediaPart(m, inline, uploaded)))
        const failed = settled.find((r) => r.status === 'rejected')
        if (failed) throw failed.reason
        const parts: Part[] = [...settled.map((r) => (r as PromiseFulfilledResult<Part>).value), { text }]
        res = await ai.models.generateContent({
          model: opts.models.analysis,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: system,
            responseMimeType: 'application/json',
            responseJsonSchema: jsonSchema,
          },
        })
      } finally {
        // Sem mídia guardada: o que subiu pela API de arquivos sai logo após a chamada.
        await deleteUploaded(uploaded)
      }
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
