import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { renderHash } from '@repo/render'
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
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'classico' })
    const r = await renderOf(s.cardId)
    const puts = store.calls.filter((c) => c.method === 'put').map((c) => c.args)
    expect(puts.map((p) => p[0])).toEqual([1, 2, 3].map((n) => `${s.u.companyId}/${s.cardId}/render-${r!.id}-0${n}.jpg`))
    expect(puts.every((p) => p[2] === 'image/jpeg')).toBe(true)
    const media = await mediaOf(s.cardId)
    expect(media.map((m) => [m.kind, m.position, m.width, m.height, m.mime, m.status, m.render_id])).toEqual(
      [0, 1, 2].map((i) => ['image', i, 1080, 1350, 'image/jpeg', 'ready', r!.id]),
    )
    expect(r).toMatchObject({
      template: 'classico',
      slide_count: 3,
      job_id: jobId,
      origin: 'web',
      origin_detail: 'teste',
      content_hash: renderHash({
        template: { base: 'classico', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {} },
        slides: SLIDES,
        cta: 'Comenta PAID',
      }),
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
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'tweet' })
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
    await renderCarousel(deps, { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId, template: 'classico' })
    const first = await renderOf(s.cardId)
    const manual = `${s.u.companyId}/${s.cardId}/manual.jpg`
    const video = `${s.u.companyId}/${s.cardId}/video.mp4`
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, position, status, origin)
      values (${s.u.companyId}, ${s.cardId}, 'image', ${manual}, 'image/jpeg', 10, 5, 'ready', 'web'),
             (${s.u.companyId}, ${s.cardId}, 'video', ${video}, 'video/mp4', 10, 6, 'ready', 'web')`
    await renderCarousel(deps, { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', replace: true })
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
      renderCarousel(fakeDeps({ cardMedia: store }), { jobId: await s.job(), companyId: s.u.companyId, cardId: s.cardId, template: 'classico' }),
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
      await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'classico' })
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
      template: 'classico',
    })
    expect(avatars.reads).toEqual([`${s.u.companyId}/a.jpg`])
    const t = await setup({ avatar: true })
    const jobId = await t.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore(), avatars: fakeAvatars({ readBytes: null }) }), {
      jobId,
      companyId: t.u.companyId,
      cardId: t.cardId,
      template: 'classico',
    })
    expect((await getJob(jobId)).status).toBe('succeeded')
  })
})

describe('renderCarousel com o template do card (H)', () => {
  it('template da company: opções no desenho, template_id e hash com as opções', async () => {
    const s = await setup()
    const style = { background: 'preto', accent: 'rosa', font: 'lora' }
    const [t] = await adminSql<{ id: string }[]>`
      insert into carousel_template (company_id, name, base, style, options)
      values (${s.u.companyId}, 'Escuro', 'tweet', ${adminSql.json(style)}, ${adminSql.json({ show_counter: false })}) returning id`
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', templateId: t!.id })
    const r = await renderOf(s.cardId)
    expect(r).toMatchObject({ template: 'tweet', template_id: t!.id, style: { ...style, options: { show_counter: false } } })
    expect(r!.content_hash).toBe(
      renderHash({ template: { base: 'tweet', style: style as never, options: { show_counter: false } }, slides: SLIDES, cta: 'Comenta PAID' }),
    )
  })

  it('template apagado com o job na fila: desenha a base do payload no visual padrão (Review Focus 4)', async () => {
    const s = await setup()
    const jobId = await s.job()
    const gone = '11111111-1111-4111-8111-111111111111'
    await renderCarousel(fakeDeps({ cardMedia: fakeCardMediaStore() }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', templateId: gone })
    const r = await renderOf(s.cardId)
    expect(r).toMatchObject({ template: 'tweet', template_id: null, style: { background: 'branco', accent: 'azul', font: 'inter', options: {} } })
    expect((await getJob(jobId)).status).toBe('succeeded')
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
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'classico' })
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
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'classico', replace: false })
    expect((await getJob(jobId)).error).toBe('conflict')
    expect((await mediaOf(s.cardId)).map((m) => m.path)).toEqual([manual])
    expect(store.objects.size).toBe(0)
  })

  it('card que passou do limite de slides com o job na fila → invalid_content', async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ title: `S${i}`, body: 'x' }))
    const s = await setup({ content: { slides: many, cta: null, caption: null } })
    const store = fakeCardMediaStore()
    const jobId = await s.job()
    await renderCarousel(fakeDeps({ cardMedia: store }), { jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'classico' })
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
      enqueueRenderCarousel(deps, { companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', ...origin }),
      enqueueRenderCarousel(deps, { companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', ...origin }),
    ])
    expect(a.jobId).toBe(b.jobId)
    expect(sent).toEqual([{ jobId: a.jobId, companyId: s.u.companyId, cardId: s.cardId, template: 'tweet', replace: false }])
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
