import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ generateContent: vi.fn() }))
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: m.generateContent, embedContent: vi.fn() }
    files = {}
  },
  FileState: {},
  createPartFromUri: () => ({}),
}))

import { createGemini, ImageGenerationRefused, setUsageListener, type UsageEvent } from '../src/index.js'

const models = { analysis: 'a', embedding: 'e', image: 'img-model' }
const gen = () => createGemini({ apiKey: 'k', models })
beforeEach(() => {
  vi.resetAllMocks()
  setUsageListener(null)
})

describe('generateImage', () => {
  it('devolve os bytes do inlineData, pede IMAGE e emite uso com images: 1', async () => {
    const events: UsageEvent[] = []
    setUsageListener((e) => events.push(e))
    m.generateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { data: Buffer.from([1, 2, 3]).toString('base64'), mimeType: 'image/png' } }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1290 },
    })
    const r = await gen().generateImage({ prompt: 'um gato', aspect: '4:3' })
    expect([...r.bytes]).toEqual([1, 2, 3])
    expect(r.mime).toBe('image/png')
    const req = m.generateContent.mock.calls[0]![0]
    expect(req.model).toBe('img-model')
    expect(req.config).toEqual({ responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '4:3' } })
    expect(events[0]).toMatchObject({ provider: 'gemini', operation: 'image', sku: 'img-model', images: 1, inputTokens: 10, outputTokens: 1290 })
  })
  it('só texto → ImageGenerationRefused', async () => {
    m.generateContent.mockResolvedValue({ candidates: [{ content: { parts: [{ text: 'não posso' }] } }] })
    await expect(gen().generateImage({ prompt: 'x', aspect: '1:1' })).rejects.toBeInstanceOf(ImageGenerationRefused)
  })
  it.each(['SAFETY', 'PROHIBITED_CONTENT'])('finishReason %s → ImageGenerationRefused', async (finishReason) => {
    m.generateContent.mockResolvedValue({ candidates: [{ finishReason }] })
    await expect(gen().generateImage({ prompt: 'x', aspect: '1:1' })).rejects.toBeInstanceOf(ImageGenerationRefused)
  })
  it('sem modelo de imagem lança', async () => {
    const ai = createGemini({ apiKey: 'k', models: { analysis: 'a', embedding: 'e' } })
    await expect(ai.generateImage({ prompt: 'x', aspect: '1:1' })).rejects.toThrow('image model not configured')
  })
})
