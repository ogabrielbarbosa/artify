import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { DEFAULT_DESIGN, deckHash } from '@repo/render/hash'
import { onJobFailed } from '../src/boss.js'
import { enqueueRenderCarousel } from '../src/enqueue.js'
import { renderCarousel } from '../src/handlers/render-carousel.js'
import { endTestSql, fakeAvatars, fakeCardMediaStore, fakeDeps, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const SLIDES = [
  { title: 'Pare de usar o ChatGPT assim', body: 'O jeito certo.' },
  { title: 'Passo 1', body: 'Contexto.' },
  { title: 'Passo 2', body: 'Formato.' },
]

async function setup(o: { platform?: 'instagram' | 'linkedin'; format?: string; content?: unknown; avatar?: boolean } = {}) {
  const u = await newCompany()
  const platform = o.platform ?? 'instagram'
  const accountId = await insertAccount(u, { platform, handle: platform === 'instagram' ? 'ogabarbosa' : 'gabriel-li' })
  if (o.avatar) await adminSql`update account set avatar_path = ${`${u.companyId}/a.jpg`}, display_name = 'Gabriel' where id = ${accountId}`
  const format = o.format ?? (platform === 'instagram' ? 'carousel' : 'document')
  const content = o.content ?? { slides: SLIDES, cta: 'Comenta PAID', caption: null }
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel', ${platform}, ${format}, ${adminSql.json(content as never)}, 'script', 'web') returning id`
  const cardId = c!.id
  const job = async () => {
    const [j] = await adminSql<{ id: string }[]>`
      insert into job (company_id, kind, card_id, origin, origin_detail, created_by)
      values (${u.companyId}, 'render_carousel', ${cardId}, 'web', 'teste', ${u.userId}) returning id`
    return j!.id
  }
  return { u, cardId, accountId, job }
}

const mediaOf = (cardId: string) =>
  adminSql`select * from card_media where card_id = ${cardId} order by kind, position`
const renderOf = async (cardId: string) => (await adminSql`select * from carousel_render where card_id = ${cardId}`)[0]

describe('renderCarousel', () => {
  it('carrossel do Instagram: JPEGs na ordem, card_media e carousel_render', async () => {
    const s = await setup()
    const store = fakeCardMediaStore()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    const r = await renderOf(s.cardId)
    const puts = store.calls.filter((c) => c.method === 'put').map((c) => c.args)
    expect(puts.map((p) => p[0])).toEqual([1, 2, 3].map((n) => `${s.u.companyId}/${s.cardId}/render-${r!.id}-0${n}.jpg`))
    expect(puts.every((p) => p[2] === 'image/jpeg')).toBe(true)
    const media = await mediaOf(s.cardId)
    expect(media.map((m) => [m.kind, m.position, m.width, m.height, m.mime, m.status, m.render_id])).toEqual(
      [0, 1, 2].map((i) => ['image', i, 1080, 1350, 'image/jpeg', 'ready', r!.id]),
    )
    expect(r).toMatchObject({
      slide_count: 3,
      job_id: jobId,
      origin: 'web',
      origin_detail: 'teste',
      design: DEFAULT_DESIGN,
      content_hash: deckHash({ design: DEFAULT_DESIGN, slides: SLIDES, cta: 'Comenta PAID' }),
    })
    expect(r!.slide_paths).toEqual(puts.map((p) => p[0]))
    const meta = await sharp(store.objects.get(media[0]!.path)!.bytes).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 1080, height: 1350 })
    const job = await getJob(jobId)
    expect(job).toMatchObject({ status: 'succeeded', progress: 3, total: 3 })
  })

  it('documento do LinkedIn: só o PDF vira card_media; os JPEGs ficam em slide_paths', async () => {
    const s = await setup({ platform: 'linkedin' })
    const store = fakeCardMediaStore()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    const media = await mediaOf(s.cardId)
    expect(media.map((m) => [m.kind, m.mime, m.position])).toEqual([['document', 'application/pdf', 0]])
    const r = await renderOf(s.cardId)
    expect(r!.slide_paths).toHaveLength(3)
    for (const p of r!.slide_paths as string[]) expect(store.objects.has(p)).toBe(true)
    expect(String.fromCharCode(...store.objects.get(media[0]!.path)!.bytes.slice(0, 4))).toBe('%PDF')
  })

  it('substitui o render anterior e a mídia subida à mão, sem tocar no vídeo', async () => {
    const s = await setup()
    const store = fakeCardMediaStore()
    const deps = fakeDeps({ cardMedia: store })
    await renderCarousel(deps, { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId })
    const first = await renderOf(s.cardId)
    const manual = `${s.u.companyId}/${s.cardId}/manual.jpg`
    const video = `${s.u.companyId}/${s.cardId}/video.mp4`
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, position, status, origin)
      values (${s.u.companyId}, ${s.cardId}, 'image', ${manual}, 'image/jpeg', 10, 5, 'ready', 'web'),
             (${s.u.companyId}, ${s.cardId}, 'video', ${video}, 'video/mp4', 10, 6, 'ready', 'web')`
    await renderCarousel(deps, { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId, replace: true })
    const second = await renderOf(s.cardId)
    expect(second!.id).not.toBe(first!.id)
    const media = await mediaOf(s.cardId)
    expect(media.filter((m) => m.kind === 'image').every((m) => m.render_id === second!.id)).toBe(true)
    expect(media.filter((m) => m.kind === 'image')).toHaveLength(3)
    expect(media.some((m) => m.path === video)).toBe(true)
    const trash = await adminSql`select path from card_media_trash where path like ${`${s.u.companyId}/${s.cardId}/%`}`
    const trashed = new Set(trash.map((t) => t.path))
    expect(trashed.has(manual)).toBe(true)
    for (const p of first!.slide_paths as string[]) expect(trashed.has(p)).toBe(true)
  })

  it('upload falha no 3º: remove os 2 que subiram, relança e não grava nada', async () => {
    const s = await setup()
    const store = fakeCardMediaStore()
    const put = store.put.bind(store)
    let n = 0
    store.put = async (path, bytes, mime) => {
      if (++n === 3) throw new Error('storage 500')
      return put(path, bytes, mime)
    }
    await expect(
      renderCarousel(fakeDeps({ cardMedia: store }), { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId }),
    ).rejects.toThrow('storage 500')
    const removed = store.calls.find((c) => c.method === 'remove')!.args[0] as string[]
    expect(removed).toHaveLength(2)
    expect(store.objects.size).toBe(0)
    expect(await renderOf(s.cardId)).toBeUndefined()
    expect(await mediaOf(s.cardId)).toHaveLength(0)
  })

  it('card mudou de formato ou ficou sem slides → invalid_content sem subir nada', async () => {
    for (const o of [{ format: 'reel', content: { caption: null } }, { content: { slides: [], cta: null, caption: null } }, { content: { slides: [{ title: ' ', body: '' }] } }]) {
      const s = await setup(o)
      const store = fakeCardMediaStore()
      const jobId = await s.job()
      await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
      expect((await getJob(jobId)).error).toBe('invalid_content')
      expect(store.calls).toHaveLength(0)
    }
  })

  it('foto da conta: lida do avatars; sem foto → iniciais e job ok', async () => {
    const png = new Uint8Array(await sharp({ create: { width: 50, height: 50, channels: 3, background: '#00ff00' } }).png().toBuffer())
    const s = await setup({ avatar: true })
    const avatars = fakeAvatars({ readBytes: png })
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore(), avatars }), {
      jobId: await s.job(),
      companyId: s.u.companyId,
      cardId: s.cardId,
    })
    expect(avatars.reads).toEqual([`${s.u.companyId}/a.jpg`])
    const t = await setup({ avatar: true })
    const jobId = await t.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore(), avatars: fakeAvatars({ readBytes: null }) }), {
      jobId,
      companyId: t.u.companyId,
      cardId: t.cardId,
    })
    expect((await getJob(jobId)).status).toBe('succeeded')
  })
})

describe('renderCarousel com o design (formato único)', () => {
  it('design do payload: grava carousel_render.design e o hash do deck', async () => {
    const s = await setup()
    const design = { ...DEFAULT_DESIGN, background: '#000000' }
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), { jobId, companyId: s.u.companyId, cardId: s.cardId, design })
    const r = await renderOf(s.cardId)
    expect((r!.design as { background: string }).background).toBe('#000000')
    expect(r!.content_hash).toBe(deckHash({ design, slides: SLIDES, cta: 'Comenta PAID' }))
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('job antigo (só templateId): usa o visual efetivo do card (marca + override), sem falhar', async () => {
    const s = await setup()
    await adminSql`insert into carousel_look (company_id, design) values (${s.u.companyId}, ${adminSql.json({ background: '#111111', accent: '#ff0000' })})`
    await adminSql`update pipeline_card set carousel_design = ${adminSql.json({ accent: '#00ff00' })} where id = ${s.cardId}`
    const jobId = await s.job()
    const gone = '11111111-1111-4111-8111-111111111111'
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', templateId: gone })
    const r = await renderOf(s.cardId)
    expect(r!.design).toMatchObject({ background: '#111111', accent: '#00FF00' })
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('design inválido no payload cai no efetivo atual', async () => {
    const s = await setup()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), {
      jobId, companyId: s.u.companyId, cardId: s.cardId, design: { background: 'nope' } as never,
    })
    expect((await renderOf(s.cardId))!.design).toEqual(DEFAULT_DESIGN)
  })

  it('photo_id fora de uuid renderiza sem a foto (photo_missing), sem lançar', async () => {
    const s = await setup()
    await adminSql`update pipeline_card set content = ${adminSql.json({ slides: [{ title: 'A', body: 'x', photo_id: "x') or 1=1 --" }], cta: null, caption: null })} where id = ${s.cardId}`
    const jobId = await s.job()
    const photos = fakeCardMediaStore()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore(), carouselPhotos: photos }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    expect((await getJob(jobId)).status).toBe('succeeded')
    const r = await renderOf(s.cardId)
    expect(r!.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ slide: 1, code: 'photo_missing' })]))
  })

  it('foto: baixa uma vez por photo_id e renderiza; foto que não existe → aviso photo_missing', async () => {
    const jpg = new Uint8Array(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#336699' } }).jpeg().toBuffer())
    const s = await setup()
    const path = `${s.u.companyId}/p1.jpg`
    const [ph] = await adminSql<{ id: string }[]>`
      insert into carousel_photo (company_id, path, width, height, bytes, origin, ready)
      values (${s.u.companyId}, ${path}, 40, 40, ${jpg.length}, 'web', true) returning id`
    const photos = fakeCardMediaStore()
    photos.objects.set(path, { bytes: jpg, mime: 'image/jpeg' })
    const missing = '22222222-2222-4222-8222-222222222222'
    await adminSql`update pipeline_card set content = ${adminSql.json({
      slides: [
        { title: 'A', body: 'x', photo_id: ph!.id },
        { title: 'B', body: 'y', photo_id: ph!.id },
        { title: 'C', body: 'z', photo_id: missing },
      ],
      cta: null,
      caption: null,
    })} where id = ${s.cardId}`
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore(), carouselPhotos: photos }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    expect(photos.calls.filter((c) => c.method === 'open')).toHaveLength(1)
    const r = await renderOf(s.cardId)
    expect(r!.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ slide: 3, code: 'photo_missing' })]))
    expect((r!.warnings as { slide: number; code: string }[]).filter((w) => w.code === 'photo_missing').map((w) => w.slide)).toEqual([3])
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('sem carouselPhotos nos deps: slides com foto saem sem ela (photo_missing)', async () => {
    const s = await setup()
    const id = '33333333-3333-4333-8333-333333333333'
    await adminSql`update pipeline_card set content = ${adminSql.json({ slides: [{ title: 'A', body: 'x', photo_id: id }], cta: null, caption: null })} where id = ${s.cardId}`
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId })
    expect((await renderOf(s.cardId))!.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'photo_missing' })]))
  })
})

describe('renderCarousel: revalida na transação (revisão final)', () => {
  it('card que passou a publicar durante o render → conflict, nada trocado, uploads removidos', async () => {
    const s = await setup()
    const store = fakeCardMediaStore()
    const put = store.put.bind(store)
    let first = true
    store.put = async (path, bytes, mime) => {
      if (first) {
        first = false
        await adminSql`update pipeline_card set publish_status = 'publishing' where id = ${s.cardId}`
      }
      return put(path, bytes, mime)
    }
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    expect((await getJob(jobId)).error).toBe('conflict')
    expect(await mediaOf(s.cardId)).toHaveLength(0)
    expect(store.objects.size).toBe(0)
  })

  it('imagem subida à mão com o job na fila e sem replace → conflict, a imagem fica', async () => {
    const s = await setup()
    const manual = `${s.u.companyId}/${s.cardId}/manual.jpg`
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, position, status, origin)
      values (${s.u.companyId}, ${s.cardId}, 'image', ${manual}, 'image/jpeg', 10, 0, 'ready', 'web')`
    const store = fakeCardMediaStore()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, replace: false })
    expect((await getJob(jobId)).error).toBe('conflict')
    expect((await mediaOf(s.cardId)).map((m) => m.path)).toEqual([manual])
    expect(store.objects.size).toBe(0)
  })

  it('card que passou do limite de slides com o job na fila → invalid_content', async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ title: `S${i}`, body: 'x' }))
    const s = await setup({ content: { slides: many, cta: null, caption: null } })
    const store = fakeCardMediaStore()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId })
    expect((await getJob(jobId)).error).toBe('invalid_content')
    expect(store.calls).toHaveLength(0)
  })
})

describe('enqueueRenderCarousel', () => {
  it('clique duplo vira o mesmo job e grava card_id', async () => {
    const s = await setup()
    const sent: any[] = []
    const deps = { sql: testSql(), enqueue: async (_q: unknown, d: unknown) => void sent.push(d) }
    const origin = { origin: 'web' as const, originDetail: null, createdBy: s.u.userId }
    const [a, b] = await Promise.all([
      enqueueRenderCarousel(deps, { companyId: s.u.companyId, cardId: s.cardId, design: DEFAULT_DESIGN, ...origin }),
      enqueueRenderCarousel(deps, { companyId: s.u.companyId, cardId: s.cardId, design: DEFAULT_DESIGN, ...origin }),
    ])
    expect(a.jobId).toBe(b.jobId)
    expect(sent).toEqual([{ jobId: a.jobId, companyId: s.u.companyId, cardId: s.cardId, design: DEFAULT_DESIGN, replace: false }])
    expect((await getJob(a.jobId)).cardId).toBe(s.cardId)
  })
})

describe('dead letter do render', () => {
  it('não mexe no card que está publicando', async () => {
    const s = await setup()
    const [pub] = await adminSql<{ id: string }[]>`
      insert into job (company_id, kind, card_id, origin) values (${s.u.companyId}, 'publish_card', ${s.cardId}, 'web') returning id`
    await adminSql`update pipeline_card set publish_status = 'publishing', publish_job_id = ${pub!.id} where id = ${s.cardId}`
    const jobId = await s.job()
    await onJobFailed(fakeDeps(), { jobId, companyId: s.u.companyId, cardId: s.cardId }, 'retries_exhausted: x')
    expect((await getJob(jobId)).status).toBe('failed')
    const [c] = await adminSql`select publish_status from pipeline_card where id = ${s.cardId}`
    expect(c!.publish_status).toBe('publishing')
  })
})
