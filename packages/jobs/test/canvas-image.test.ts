import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { ImageError, ImageGenerationRefused, ImageModelNotConfigured } from '@repo/integrations'
import { enqueueCanvasImage } from '../src/enqueue.js'
import { canvasImage, type CanvasImageData } from '../src/handlers/canvas-image.js'
import { onJobFailed } from '../src/boss.js'
import type { JobDeps } from '../src/deps.js'
import { CANVAS_IMAGE_MAX_PIXELS } from '../src/config.js'
import { endTestSql, fakeAI, fakeCardMediaStore, fakeDeps, type FakeCardMediaStore } from './fakes.js'
import { created, getJob, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type U = { userId: string; companyId: string }
type ApplyArgs = Parameters<NonNullable<JobDeps['applyCanvasImage']>>[0]
type ApplyResult = Awaited<ReturnType<NonNullable<JobDeps['applyCanvasImage']>>>
type ClearArgs = Parameters<NonNullable<JobDeps['clearCanvasImage']>>[0]

const jpeg = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 30, b: 30 } } }).jpeg().toBuffer().then((b) => new Uint8Array(b))
const transparentPng = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0.4 } } }).png().toBuffer().then((b) => new Uint8Array(b))

async function setup(u: U) {
  const [card] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, origin) values (${u.companyId}, 'Card', 'instagram', 'carousel', 'web') returning id`
  const [job] = await adminSql<{ id: string }[]>`
    insert into job (company_id, kind, card_id, origin, origin_detail, created_by)
    values (${u.companyId}, 'canvas_image', ${card!.id}, 'mcp', 'claude', ${u.userId}) returning id`
  return { cardId: card!.id, jobId: job!.id }
}

function data(u: U, s: { cardId: string; jobId: string }, o: Partial<CanvasImageData> = {}): CanvasImageData {
  return {
    companyId: u.companyId,
    jobId: s.jobId,
    cardId: s.cardId,
    pageId: 'p_1',
    elementId: 'e_1',
    target: 'element',
    pending: 'pending_abc',
    mode: 'url',
    url: 'https://img.example.com/a.jpg',
    aspect: '3:4',
    ...o,
  }
}

function deps(o: {
  download?: (url: string) => Promise<{ bytes: Uint8Array; mime: string }>
  generate?: () => Promise<{ bytes: Uint8Array; mime: string }>
  apply?: (a: ApplyArgs) => Promise<ApplyResult>
  store?: FakeCardMediaStore
  noApply?: boolean
} = {}) {
  const store = o.store ?? fakeCardMediaStore()
  const applied: ApplyArgs[] = []
  const cleared: ClearArgs[] = []
  const d = fakeDeps({
    clearCanvasImage: async (a: ClearArgs) => {
      cleared.push(a)
    },
    ai: fakeAI({ generateImage: o.generate ?? (async () => ({ bytes: await jpeg(100, 100), mime: 'image/jpeg' })) }),
    carouselPhotos: store,
    images: {
      download: (async (url: string) => {
        const r = await (o.download ?? (async () => ({ bytes: await jpeg(800, 600), mime: 'image/jpeg' })))(url)
        return { ...r, finalUrl: url }
      }) as never,
    },
    ...(o.noApply
      ? {}
      : {
          applyCanvasImage: async (a: ApplyArgs) => {
            applied.push(a)
            return o.apply ? o.apply(a) : 'applied'
          },
        }),
  })
  return { d, store, applied, cleared }
}

const photosOf = (companyId: string) =>
  adminSql<{ id: string; path: string; mime: string; width: number; height: number; bytes: number; ready: boolean; source: string; source_url: string | null; prompt: string | null; origin: string; created_by: string | null }[]>`
    select id, path, mime, width, height, bytes, ready, source, source_url, prompt, origin, created_by
    from carousel_photo where company_id = ${companyId}`

describe('canvasImage', () => {
  it('url: sobe a foto (source url), grava ready e liga ao espaço pelo pending', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, store, applied } = deps()
    await canvasImage(d, data(u, s))

    const [p] = await photosOf(u.companyId)
    expect(p).toMatchObject({
      mime: 'image/jpeg',
      width: 800,
      height: 600,
      ready: true,
      source: 'url',
      source_url: 'https://img.example.com/a.jpg',
      prompt: null,
      origin: 'mcp',
      created_by: u.userId,
    })
    expect(p!.path).toBe(`${u.companyId}/${p!.id}.jpg`)
    expect(store.objects.get(p!.path)?.mime).toBe('image/jpeg')
    expect(p!.bytes).toBe(store.objects.get(p!.path)!.bytes.length)
    expect(applied).toEqual([
      {
        companyId: u.companyId,
        userId: u.userId,
        cardId: s.cardId,
        pageId: 'p_1',
        elementId: 'e_1',
        target: 'element',
        pending: 'pending_abc',
        photoId: p!.id,
      },
    ])
    expect(await getJob(s.jobId)).toMatchObject({ status: 'succeeded', error: null })
  })

  it('prompt: gera no Gemini (source generated, prompt guardado)', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const asked: unknown[] = []
    const { d } = deps({
      generate: async () => ({ bytes: await jpeg(640, 480), mime: 'image/jpeg' }),
    })
    const gen = d.ai.generateImage
    d.ai = { ...d.ai, generateImage: async (a) => (asked.push(a), gen(a)) }
    await canvasImage(d, data(u, s, { mode: 'prompt', url: undefined, prompt: 'um gato astronauta', aspect: '3:4', target: 'background', elementId: null }))

    const [p] = await photosOf(u.companyId)
    expect(p).toMatchObject({ source: 'generated', prompt: 'um gato astronauta', source_url: null, ready: true })
    expect(asked).toEqual([{ prompt: 'um gato astronauta', aspect: '3:4' }])
    expect(await getJob(s.jobId)).toMatchObject({ status: 'succeeded' })
  })

  it('not_an_image: job failed com o código e nenhuma foto', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, store, applied } = deps({
      download: async () => {
        throw new ImageError('not_an_image')
      },
    })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'not_an_image' })
    expect(await photosOf(u.companyId)).toEqual([])
    expect(store.objects.size).toBe(0)
    expect(applied).toEqual([])
  })

  it('recusa do Gemini: generation_refused', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d } = deps({
      generate: async () => {
        throw new ImageGenerationRefused('SAFETY')
      },
    })
    await canvasImage(d, data(u, s, { mode: 'prompt', url: undefined, prompt: 'x' }))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'generation_refused' })
    expect(await photosOf(u.companyId)).toEqual([])
  })

  it('bytes que o sharp não lê: decode_failed', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const bad = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5])
    const { d } = deps({ download: async () => ({ bytes: bad, mime: 'image/jpeg' }) })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'decode_failed' })
    expect(await photosOf(u.companyId)).toEqual([])
  })

  it('erro de rede do Gemini lança (retry) sem foto', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d } = deps({
      generate: async () => {
        throw new Error('fetch failed')
      },
    })
    await expect(canvasImage(d, data(u, s, { mode: 'prompt', url: undefined, prompt: 'x' }))).rejects.toThrow('fetch failed')
    expect(await photosOf(u.companyId)).toEqual([])
  })

  it('erro do Storage lança (retry) e nenhuma foto fica ready', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const store = fakeCardMediaStore()
    store.put = async () => {
      throw new Error('storage upload: HTTP 500')
    }
    const { d, applied } = deps({ store })
    await expect(canvasImage(d, data(u, s))).rejects.toThrow('HTTP 500')
    expect(await photosOf(u.companyId)).toEqual([])
    expect(applied).toEqual([])
  })

  it('card travado: job succeeded com o motivo e a foto fica na biblioteca', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d } = deps({ apply: async () => 'card_locked' })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'succeeded', error: 'card_locked' })
    expect(await photosOf(u.companyId)).toHaveLength(1)
  })

  it('pedido substituído (superseded): idem, foto mantida', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d } = deps({ apply: async () => 'superseded' })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'succeeded', error: 'superseded' })
    expect((await photosOf(u.companyId))[0]).toMatchObject({ ready: true })
  })

  it('sem applyCanvasImage ligado: not_configured, sem baixar', async () => {
    const u = await newCompany()
    const s = await setup(u)
    let downloads = 0
    const { d } = deps({
      noApply: true,
      download: async () => {
        downloads++
        return { bytes: await jpeg(10, 10), mime: 'image/jpeg' }
      },
    })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'not_configured' })
    expect(downloads).toBe(0)
  })

  it.each([
    ['image_unreachable', () => new ImageError('image_unreachable')],
    ['not_an_image', () => new ImageError('not_an_image')],
    ['blocked_url', () => new ImageError('blocked_url')],
    ['too_large', () => new ImageError('too_large')],
  ] as const)('falha definitiva %s tira o pending do espaço', async (code, err) => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, cleared } = deps({
      download: async () => {
        throw err()
      },
    })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: code })
    expect(cleared).toEqual([{ companyId: u.companyId, userId: u.userId, cardId: s.cardId, pageId: 'p_1', pending: 'pending_abc' }])
  })

  it('generation_refused e decode_failed também tiram o pending', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, cleared } = deps({
      generate: async () => {
        throw new ImageGenerationRefused('SAFETY')
      },
    })
    await canvasImage(d, data(u, s, { mode: 'prompt', url: undefined, prompt: 'x' }))
    const s2 = await setup(u)
    const { d: d2, cleared: c2 } = deps({ download: async () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]), mime: 'image/jpeg' }) })
    await canvasImage(d2, data(u, s2))
    expect(cleared).toHaveLength(1)
    expect(c2).toHaveLength(1)
    expect(await getJob(s2.jobId)).toMatchObject({ status: 'failed', error: 'decode_failed' })
  })

  it('sem modelo de imagem: not_configured definitivo (sem retry) e tira o pending', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, cleared } = deps({
      generate: async () => {
        throw new ImageModelNotConfigured()
      },
    })
    await canvasImage(d, data(u, s, { mode: 'prompt', url: undefined, prompt: 'x' }))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'not_configured' })
    expect(cleared).toHaveLength(1)
  })

  it('tentativas esgotadas (job_failed) tiram o pending e fecham o job', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, cleared } = deps()
    await onJobFailed(d, data(u, s) as never, 'retries_exhausted: x')
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed' })
    expect(cleared).toEqual([{ companyId: u.companyId, userId: u.userId, cardId: s.cardId, pageId: 'p_1', pending: 'pending_abc' }])
  })

  it('PNG com transparência continua PNG', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, store } = deps({ download: async () => ({ bytes: await transparentPng(300, 200), mime: 'image/png' }) })
    await canvasImage(d, data(u, s))
    const [p] = await photosOf(u.companyId)
    expect(p).toMatchObject({ mime: 'image/png', width: 300, height: 200 })
    expect(p!.path).toBe(`${u.companyId}/${p!.id}.png`)
    const meta = await sharp(store.objects.get(p!.path)!.bytes).metadata()
    expect(meta).toMatchObject({ format: 'png', hasAlpha: true })
  })

  it('imagem acima do teto de pixels: too_large sem decodificar nem gravar foto', async () => {
    const u = await newCompany()
    const s = await setup(u)
    // 7000×7000 = 49 M pixels (> CANVAS_IMAGE_MAX_PIXELS): arquivo pequeno, cor lisa.
    const huge = new Uint8Array(
      await sharp({ create: { width: 7000, height: 7000, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer(),
    )
    expect(7000 * 7000).toBeGreaterThan(CANVAS_IMAGE_MAX_PIXELS)
    const { d, store, applied } = deps({ download: async () => ({ bytes: huge, mime: 'image/png' }) })
    await canvasImage(d, data(u, s))
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'too_large' })
    expect(await photosOf(u.companyId)).toEqual([])
    expect(store.objects.size).toBe(0)
    expect(applied).toEqual([])
  })

  it('retry depois de gravar a foto: não gera de novo nem duplica a foto', async () => {
    const u = await newCompany()
    const s = await setup(u)
    let generated = 0
    let applyCalls = 0
    const { d } = deps({
      generate: async () => {
        generated++
        return { bytes: await jpeg(300, 300), mime: 'image/jpeg' }
      },
      apply: async () => {
        if (++applyCalls === 1) throw new Error('db caiu')
        return 'applied'
      },
    })
    const job = data(u, s, { mode: 'prompt', url: undefined, prompt: 'lua' })
    await expect(canvasImage(d, job)).rejects.toThrow('db caiu')
    await canvasImage(d, job)
    expect(generated).toBe(1)
    expect(applyCalls).toBe(2)
    expect(await photosOf(u.companyId)).toHaveLength(1)
    expect(await getJob(s.jobId)).toMatchObject({ status: 'succeeded', error: null })
  })

  it('JPEG de 4000 px sai com 2160 no lado maior', async () => {
    const u = await newCompany()
    const s = await setup(u)
    const { d, store } = deps({ download: async () => ({ bytes: await jpeg(4000, 2000), mime: 'image/jpeg' }) })
    await canvasImage(d, data(u, s))
    const [p] = await photosOf(u.companyId)
    expect(p).toMatchObject({ mime: 'image/jpeg', width: 2160, height: 1080 })
    const meta = await sharp(store.objects.get(p!.path)!.bytes).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 2160, height: 1080 })
  })
})

describe('enqueueCanvasImage', () => {
  it('grava o job canvas_image com card_id e envia o payload', async () => {
    const u = await newCompany()
    const { cardId } = await setup(u)
    const enqueued: { queue: string; data: unknown }[] = []
    const d = fakeDeps({
      enqueue: async (queue, payload) => {
        enqueued.push({ queue, data: payload })
      },
    })
    const { jobId } = await enqueueCanvasImage(d, {
      companyId: u.companyId,
      cardId,
      pageId: 'p_1',
      elementId: null,
      target: 'background',
      pending: 'pend_1',
      mode: 'prompt',
      prompt: 'praia',
      aspect: '9:16',
      origin: 'mcp',
      originDetail: 'claude',
      createdBy: u.userId,
    })
    expect(await getJob(jobId)).toMatchObject({ kind: 'canvas_image', cardId, status: 'queued', origin: 'mcp', createdBy: u.userId })
    expect(enqueued).toEqual([
      {
        queue: 'canvas_image',
        data: {
          companyId: u.companyId,
          jobId,
          cardId,
          pageId: 'p_1',
          elementId: null,
          target: 'background',
          pending: 'pend_1',
          mode: 'prompt',
          prompt: 'praia',
          aspect: '9:16',
        },
      },
    ])
  })
})
