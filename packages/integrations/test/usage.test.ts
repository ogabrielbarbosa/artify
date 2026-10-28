import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const m = vi.hoisted(() => ({ generateContent: vi.fn(), embedContent: vi.fn() }))

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: m.generateContent, embedContent: m.embedContent }
    files = {}
  },
  FileState: { ACTIVE: 'ACTIVE', FAILED: 'FAILED' },
  createPartFromUri: (uri: string, mimeType: string) => ({ fileData: { fileUri: uri, mimeType } }),
}))

import { ApifyRunError, runActor, type ApifyLike } from '../src/apify/client.js'
import { createGemini } from '../src/gemini/client.js'
import { setUsageListener, type UsageEvent } from '../src/usage.js'

const events: UsageEvent[] = []
beforeEach(() => {
  vi.resetAllMocks()
  events.length = 0
  setUsageListener((e) => events.push(e))
})
afterEach(() => setUsageListener(null))

const apify = (status: string, usageTotalUsd?: number): ApifyLike => ({
  actor: () => ({ call: async () => ({ id: 'r1', status, defaultDatasetId: 'd', usageTotalUsd }) }),
  dataset: () => ({ listItems: async () => ({ items: [{ a: 1 }] }) }),
})

describe('runActor', () => {
  it('emite o custo do run', async () => {
    await runActor('t', 'apify/instagram-scraper', {}, { client: apify('SUCCEEDED', 0.004) })
    expect(events).toEqual([
      { provider: 'apify', operation: 'actor', sku: 'apify/instagram-scraper', externalId: 'r1', costUsd: 0.004 },
    ])
  })

  it('run que falhou também emite (o Apify cobra igual) e lança', async () => {
    const err = await runActor('t', 'x/y', {}, { client: apify('FAILED', 0.01) }).catch((e) => e)
    expect(err).toBeInstanceOf(ApifyRunError)
    expect(events[0]).toMatchObject({ costUsd: 0.01, externalId: 'r1' })
  })

  it('sem usageTotalUsd emite custo nulo', async () => {
    await runActor('t', 'x/y', {}, { client: apify('SUCCEEDED') })
    expect(events[0]).toMatchObject({ costUsd: null })
  })

  it('ouvinte que lança não muda o resultado', async () => {
    setUsageListener(() => {
      throw new Error('boom')
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await runActor('t', 'x/y', {}, { client: apify('SUCCEEDED', 1) })).toEqual([{ a: 1 }])
    warn.mockRestore()
  })
})

describe('Gemini', () => {
  const ai = () => createGemini({ apiKey: 'k', models: { analysis: 'gemini-x', embedding: 'emb-x' } })
  const usageMetadata = {
    promptTokenCount: 100,
    candidatesTokenCount: 20,
    thoughtsTokenCount: 5,
    cachedContentTokenCount: 10,
  }

  it('structured emite os tokens (saída = candidates + thoughts)', async () => {
    m.generateContent.mockResolvedValue({ text: '{"a":1}', usageMetadata })
    await ai().structured({ schema: z.object({ a: z.number() }), system: 's', text: 't' })
    expect(events).toEqual([
      {
        provider: 'gemini',
        operation: 'structured',
        sku: 'gemini-x',
        inputTokens: 100,
        outputTokens: 25,
        cachedTokens: 10,
        searchQueries: 0,
      },
    ])
  })

  it('resposta fora do schema ainda emite (os tokens foram cobrados)', async () => {
    m.generateContent.mockResolvedValue({ text: '{"a":"x"}', usageMetadata })
    await expect(ai().structured({ schema: z.object({ a: z.number() }), system: 's', text: 't' })).rejects.toThrow()
    expect(events).toHaveLength(1)
  })

  it('searchWeb conta as buscas do grounding e o prompt da ferramenta como entrada', async () => {
    m.generateContent.mockResolvedValue({
      text: 'resumo',
      usageMetadata: { ...usageMetadata, toolUsePromptTokenCount: 50 },
      candidates: [{ groundingMetadata: { webSearchQueries: ['a', 'b'], groundingChunks: [] } }],
    })
    await ai().searchWeb('q')
    expect(events[0]).toMatchObject({ operation: 'search', sku: 'gemini-x', searchQueries: 2, inputTokens: 150 })
  })

  it('embed emite com o modelo de embedding e estima os tokens (~4 caracteres por token)', async () => {
    m.embedContent.mockResolvedValue({ embeddings: [{ values: new Array(1536).fill(0) }] })
    await ai().embed('a'.repeat(10))
    expect(events[0]).toMatchObject({ provider: 'gemini', operation: 'embed', sku: 'emb-x', inputTokens: 3 })
  })
})
