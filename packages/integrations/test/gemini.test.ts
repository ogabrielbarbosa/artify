import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const m = vi.hoisted(() => ({
  generateContent: vi.fn(),
  embedContent: vi.fn(),
  upload: vi.fn(),
  get: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: m.generateContent, embedContent: m.embedContent }
    files = { upload: m.upload, get: m.get, delete: m.delete }
  },
  FileState: { PROCESSING: 'PROCESSING', ACTIVE: 'ACTIVE', FAILED: 'FAILED' },
  createPartFromUri: (uri: string, mimeType: string) => ({ fileData: { fileUri: uri, mimeType } }),
}))

import { createGemini, GEMINI_INLINE_MAX_REQUEST_BYTES } from '../src/gemini/client.js'

const models = { analysis: 'analysis-model', embedding: 'embedding-model' }
const ai = (extra = {}) => createGemini({ apiKey: 'k', models, ...extra })
const schema = z.object({ hook: z.string(), score: z.number() })

beforeEach(() => vi.resetAllMocks())

describe('structured', () => {
  it('pede JSON com responseJsonSchema e devolve o resultado validado', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"oi","score":3}' })
    const out = await ai().structured({ schema, system: 'sys', text: 'conteúdo' })
    expect(out).toEqual({ hook: 'oi', score: 3 })
    const req = m.generateContent.mock.calls[0]![0]
    expect(req.model).toBe('analysis-model')
    expect(req.config.systemInstruction).toBe('sys')
    expect(req.config.responseMimeType).toBe('application/json')
    expect(req.config.responseJsonSchema.properties.hook).toBeDefined()
    expect(req.config.responseJsonSchema.$schema).toBeUndefined()
    expect(req.contents[0].parts[0]).toEqual({ text: 'conteúdo' })
  })

  it('structured rejeita resposta fora do schema', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":1}' })
    await expect(ai().structured({ schema, system: 's', text: 't' })).rejects.toThrow(/schema/i)
  })

  it('rejeita resposta que não é JSON ou vazia', async () => {
    m.generateContent.mockResolvedValue({ text: 'não é json' })
    await expect(ai().structured({ schema, system: 's', text: 't' })).rejects.toThrow(/JSON/)
    m.generateContent.mockResolvedValue({ text: undefined })
    await expect(ai().structured({ schema, system: 's', text: 't' })).rejects.toThrow(/vazia/)
  })

  it('mídia pequena vai inline em base64', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'a.mp4')
    writeFileSync(p, Buffer.from('abc'))
    await ai().structured({ schema, system: 's', text: 't', media: [{ path: p, mimeType: 'video/mp4' }] })
    expect(m.upload).not.toHaveBeenCalled()
    const parts = m.generateContent.mock.calls[0]![0].contents[0].parts
    expect(parts[0]).toEqual({
      inlineData: { mimeType: 'video/mp4', data: Buffer.from('abc').toString('base64') },
    })
  })

  it('mídia acima do limite vai pela API de arquivos e espera ACTIVE', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    m.upload.mockResolvedValue({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'PROCESSING' })
    m.get
      .mockResolvedValueOnce({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'PROCESSING' })
      .mockResolvedValueOnce({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'ACTIVE' })
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'big.mp4')
    writeFileSync(p, Buffer.alloc(11))
    await ai({ inlineMaxBytes: 10, pollIntervalMs: 1 }).structured({
      schema, system: 's', text: 't', media: [{ path: p, mimeType: 'video/mp4' }],
    })
    expect(m.upload).toHaveBeenCalledWith({ file: p, config: { mimeType: 'video/mp4' } })
    expect(m.get).toHaveBeenCalledTimes(2)
    const parts = m.generateContent.mock.calls[0]![0].contents[0].parts
    expect(parts[0]).toEqual({ fileData: { fileUri: 'gs://f/1', mimeType: 'video/mp4' } })
  })

  it('arquivo que falha no processamento ou estoura o timeout lança erro', async () => {
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'big.mp4')
    writeFileSync(p, Buffer.alloc(11))
    const media = [{ path: p, mimeType: 'video/mp4' }]
    m.upload.mockResolvedValue({ name: 'files/1', state: 'FAILED' })
    await expect(
      ai({ inlineMaxBytes: 10 }).structured({ schema, system: 's', text: 't', media }),
    ).rejects.toThrow(/FAILED/)
    m.upload.mockResolvedValue({ name: 'files/1', state: 'PROCESSING' })
    m.get.mockResolvedValue({ name: 'files/1', state: 'PROCESSING' })
    await expect(
      ai({ inlineMaxBytes: 10, pollIntervalMs: 1, uploadTimeoutMs: 5 }).structured({
        schema, system: 's', text: 't', media,
      }),
    ).rejects.toThrow(/timeout/i)
  })

  it('apaga da API de arquivos o que subiu, depois da chamada, mesmo se ela falhar', async () => {
    m.upload.mockResolvedValue({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'ACTIVE' })
    m.delete.mockResolvedValue({})
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'big.mp4')
    writeFileSync(p, Buffer.alloc(11))
    const media = [{ path: p, mimeType: 'video/mp4' }]

    m.generateContent.mockImplementation(async () => {
      expect(m.delete).not.toHaveBeenCalled()
      return { text: '{"hook":"a","score":1}' }
    })
    await ai({ inlineMaxBytes: 10 }).structured({ schema, system: 's', text: 't', media })
    expect(m.delete).toHaveBeenCalledWith({ name: 'files/1' })

    m.delete.mockClear()
    m.generateContent.mockRejectedValue(new Error('gemini fora'))
    await expect(ai({ inlineMaxBytes: 10 }).structured({ schema, system: 's', text: 't', media })).rejects.toThrow(
      'gemini fora',
    )
    expect(m.delete).toHaveBeenCalledWith({ name: 'files/1' })
  })

  it('falha ao apagar o arquivo não derruba a análise (só registra)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    m.upload.mockResolvedValue({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'ACTIVE' })
    m.delete.mockRejectedValue(new Error('403'))
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'big.mp4')
    writeFileSync(p, Buffer.alloc(11))
    const out = await ai({ inlineMaxBytes: 10 }).structured({
      schema, system: 's', text: 't', media: [{ path: p, mimeType: 'video/mp4' }],
    })
    expect(out).toEqual({ hook: 'a', score: 1 })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('files/1'), expect.any(Error))
    warn.mockRestore()
  })

  it('mídia inline não chama delete', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'a.mp4')
    writeFileSync(p, Buffer.from('abc'))
    await ai().structured({ schema, system: 's', text: 't', media: [{ path: p, mimeType: 'video/mp4' }] })
    expect(m.delete).not.toHaveBeenCalled()
  })

  it('mídia por URL vai como fileData/uri', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    await ai().structured({
      schema, system: 's', text: 't', media: [{ url: 'https://youtu.be/x', mimeType: 'video/mp4' }],
    })
    const parts = m.generateContent.mock.calls[0]![0].contents[0].parts
    expect(parts[0]).toEqual({ fileData: { fileUri: 'https://youtu.be/x', mimeType: 'video/mp4' } })
  })

  it('expõe o modelo de análise e um limite inline abaixo dos 20 MB por requisição da doc', () => {
    expect(ai().analysisModel).toBe('analysis-model')
    expect(GEMINI_INLINE_MAX_REQUEST_BYTES).toBeLessThan(20 * 1024 * 1024)
  })

  it('decide pelo tamanho total codificado: dois arquivos que cabem sozinhos mas não juntos vão pela API de arquivos', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    m.upload.mockImplementation(async ({ file }: { file: string }) => ({
      name: `files/${file}`, uri: `gs://${file}`, mimeType: 'image/jpeg', state: 'ACTIVE',
    }))
    const dir = mkdtempSync(join(tmpdir(), 'gem-'))
    const a = join(dir, 'a.jpg')
    const b = join(dir, 'b.jpg')
    // 450 bytes crus = 600 em base64 cada; com texto, system e schema, um cabe em 1000, os dois não.
    writeFileSync(a, Buffer.alloc(450))
    writeFileSync(b, Buffer.alloc(450))
    const one = [{ path: a, mimeType: 'image/jpeg' }]
    const both = [...one, { path: b, mimeType: 'image/jpeg' }]

    await ai({ inlineMaxBytes: 1000 }).structured({ schema, system: 's', text: 't', media: one })
    expect(m.upload).not.toHaveBeenCalled()

    await ai({ inlineMaxBytes: 1000 }).structured({ schema, system: 's', text: 't', media: both })
    expect(m.upload).toHaveBeenCalledTimes(2)
    const parts = m.generateContent.mock.calls[1]![0].contents[0].parts
    expect(parts.slice(0, 2)).toEqual([
      { fileData: { fileUri: `gs://${a}`, mimeType: 'image/jpeg' } },
      { fileData: { fileUri: `gs://${b}`, mimeType: 'image/jpeg' } },
    ])
  })

  it('o texto e o system contam no tamanho da requisição', async () => {
    m.generateContent.mockResolvedValue({ text: '{"hook":"a","score":1}' })
    m.upload.mockResolvedValue({ name: 'files/1', uri: 'gs://f/1', mimeType: 'video/mp4', state: 'ACTIVE' })
    const p = join(mkdtempSync(join(tmpdir(), 'gem-')), 'a.mp4')
    writeFileSync(p, Buffer.alloc(30)) // 40 em base64
    const media = [{ path: p, mimeType: 'video/mp4' }]
    await ai({ inlineMaxBytes: 1000 }).structured({ schema, system: 's', text: 'x'.repeat(2000), media })
    expect(m.upload).toHaveBeenCalledTimes(1)
  })
})

describe('embed', () => {
  it('pede 1536 dimensões e devolve o vetor', async () => {
    m.embedContent.mockResolvedValue({ embeddings: [{ values: new Array(1536).fill(0.1) }] })
    const v = await ai().embed('texto')
    expect(v).toHaveLength(1536)
    expect(m.embedContent.mock.calls[0]![0]).toMatchObject({
      model: 'embedding-model',
      contents: 'texto',
      config: { outputDimensionality: 1536 },
    })
  })

  it('embed rejeita vetor com tamanho diferente de 1536', async () => {
    m.embedContent.mockResolvedValue({ embeddings: [{ values: [0.1, 0.2] }] })
    await expect(ai().embed('x')).rejects.toThrow(/1536/)
    m.embedContent.mockResolvedValue({ embeddings: [] })
    await expect(ai().embed('x')).rejects.toThrow(/1536|vazi/)
  })
})

describe('searchWeb', () => {
  const grounding = JSON.parse(
    readFileSync(new URL('../fixtures/gemini-grounding.json', import.meta.url), 'utf8'),
  )
  const redirect = (u: string) => `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${u}`
  // Resolve cada redirect para um destino previsível.
  const okFetch = () =>
    vi.fn(async (url: string | URL | Request) => {
      const key = String(url).split('/').pop()
      return new Response(null, { status: 302, headers: { location: `https://site-${key}.com/x` } })
    })

  it('chama generateContent com tools googleSearch e o modelo de análise', async () => {
    m.generateContent.mockResolvedValue(grounding)
    await ai({ fetch: okFetch() }).searchWeb('novidades de IA')
    const req = m.generateContent.mock.calls[0]![0]
    expect(req.model).toBe('analysis-model')
    expect(req.config.tools).toEqual([{ googleSearch: {} }])
    expect(req.config.responseMimeType).toBeUndefined()
    expect(JSON.stringify(req.contents)).toContain('novidades de IA')
  })

  it('fontes vêm só da groundingMetadata, com o snippet dos supports', async () => {
    m.generateContent.mockResolvedValue(grounding)
    const out = await ai({ fetch: okFetch() }).searchWeb('q')
    expect(out.summary).toContain('inventado.com')
    expect(out.sources.map((s) => s.url)).toEqual([
      'https://site-AAA.com/x',
      'https://site-BBB.com/x',
      'https://site-CCC.com/x',
    ])
    expect(out.sources.some((s) => s.url.includes('inventado.com'))).toBe(false)
    expect(out.sources[0]).toEqual({
      url: 'https://site-AAA.com/x',
      title: 'techcrunch.com',
      snippet: 'A OpenAI lançou um agente novo. O agente roda tarefas no navegador.',
    })
    expect(out.sources[1]!.snippet).toBe('A OpenAI lançou um agente novo.')
  })

  it('redirect resolvido pelo Location', async () => {
    m.generateContent.mockResolvedValue(grounding)
    const f = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(null, { status: 302, headers: { location: 'https://techcrunch.com/x' } }),
    )
    const out = await ai({ fetch: f }).searchWeb('q')
    expect(f.mock.calls[0]![0]).toBe(redirect('AAA'))
    expect(f.mock.calls[0]![1]?.redirect).toBe('manual')
    // As três fontes caem na mesma URL final: dedup.
    expect(out.sources).toHaveLength(1)
    expect(out.sources[0]!.url).toBe('https://techcrunch.com/x')
  })

  it('falha ao resolver mantém o redirect', async () => {
    m.generateContent.mockResolvedValue(grounding)
    const f = vi.fn(async () => {
      throw new Error('rede')
    })
    const out = await ai({ fetch: f }).searchWeb('q')
    expect(out.sources.map((s) => s.url)).toEqual([redirect('AAA'), redirect('BBB'), redirect('CCC')])
  })

  it('sem groundingMetadata devolve sources vazio, sem lançar', async () => {
    m.generateContent.mockResolvedValue({ text: 'sem busca', candidates: [{}] })
    const out = await ai({ fetch: okFetch() }).searchWeb('q')
    expect(out).toEqual({ summary: 'sem busca', sources: [] })
  })
})
