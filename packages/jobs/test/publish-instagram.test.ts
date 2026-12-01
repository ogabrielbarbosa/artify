import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { OfficialApiError, type IgContainerStatus } from '@repo/integrations'
import { canvasHash, newCanvas, SYSTEM_STYLES } from '@repo/render/canvas'
import { publishCard } from '../src/publishing/publish-card.js'
import { endTestSql } from './fakes.js'
import { callsTo, fakeInstagramOfficial, fixtureIgMedia, useTestKeys } from './fakes-official.js'
import { created } from './helpers.js'
import { cardRow, jobRow, publishSetup } from './publish-helpers.js'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const data = (s: { jobId: string; u: { companyId: string }; cardId: string }) => ({
  jobId: s.jobId,
  companyId: s.u.companyId,
  cardId: s.cardId,
})
/** getContainer devolvendo a sequência dada (o último se repete). */
const seq = (...statuses: IgContainerStatus[]) => {
  let i = 0
  return async () => ({ status: statuses[Math.min(i++, statuses.length - 1)]!, detail: 'detalhe da Meta' })
}
const nowMedia = () => ({ ...fixtureIgMedia(), timestamp: new Date() })

describe('publishCard (Instagram)', () => {
  it('reel feliz: post pelo shortcode, card publicado e análise com a mídia original', async () => {
    const s = await publishSetup({})
    await publishCard(s.deps, data(s))
    expect(callsTo(s.ig, 'publishContainer')).toHaveLength(1)
    const [create] = callsTo(s.ig, 'createContainer')
    expect(create!.args[1]).toMatchObject({ kind: 'reel', caption: 'Legenda do reel\n\n#ia', shareToFeed: true })
    expect((create!.args[1] as { videoUrl: string }).videoUrl).toMatch(/^https:\/\/storage\.test\/sign\/.+\?ttl=3600$/)
    const card = await cardRow(s.cardId)
    expect(card).toMatchObject({
      publish_status: 'published',
      status: 'published',
      published_external_id: '17920000000000001',
      published_url: 'https://www.instagram.com/reel/DQx1AbCdEfG/',
      publish_lease_until: null,
    })
    expect(card.published_at).not.toBeNull()
    const [post] = await adminSql`select id, external_id, platform_data, url from post where id = ${card.published_post_id}`
    expect(post).toMatchObject({ external_id: 'DQx1AbCdEfG', url: 'https://www.instagram.com/reel/DQx1AbCdEfG/' })
    expect(post!.platform_data).toMatchObject({ ig_media_id: '17920000000000001' })
    const analyze = s.enqueued.find((e) => e.queue === 'analyze_post')!
    expect(analyze.data).toMatchObject({ postId: post!.id, jobId: null })
    expect(analyze.data.media.videoUrl).toMatch(/^https:\/\/storage\.test\/sign\//)
    expect((await jobRow(s.jobId)).status).toBe('succeeded')
  })

  it('carrossel: um filho por imagem gravado antes do pai', async () => {
    const jpg = { kind: 'image' as const, mime: 'image/jpeg' }
    const s = await publishSetup({ format: 'carousel', content: { caption: 'Carrossel' }, media: [jpg, jpg, jpg] })
    await publishCard(s.deps, data(s))
    const creates = callsTo(s.ig, 'createContainer').map((c) => (c.args[1] as { kind: string }).kind)
    expect(creates).toEqual(['carousel_image', 'carousel_image', 'carousel_image', 'carousel'])
    const parent = callsTo(s.ig, 'createContainer')[3]!.args[1] as { children: string[] }
    const card = await cardRow(s.cardId)
    expect(card.publish_state.children.map((c: { containerId: string }) => c.containerId)).toEqual(parent.children)
    expect(card.publish_status).toBe('published')
  })

  it('IN_PROGRESS → FINISHED consulta de novo', async () => {
    const s = await publishSetup({ official: { ig: fakeInstagramOfficial({ getContainer: seq('IN_PROGRESS', 'IN_PROGRESS', 'FINISHED') }) } })
    await publishCard(s.deps, data(s))
    expect(callsTo(s.ig, 'getContainer')).toHaveLength(3)
    expect((await cardRow(s.cardId)).publish_status).toBe('published')
  })

  it('ERROR falha com o texto da Meta', async () => {
    const s = await publishSetup({ official: { ig: fakeInstagramOfficial({ getContainer: seq('ERROR') }) } })
    await publishCard(s.deps, data(s))
    expect(await cardRow(s.cardId)).toMatchObject({ publish_status: 'failed', publish_error_code: 'container_error' })
    expect((await cardRow(s.cardId)).publish_error).toContain('detalhe da Meta')
    expect(callsTo(s.ig, 'publishContainer')).toHaveLength(0)
    expect((await jobRow(s.jobId)).status).toBe('failed')
  })

  it('EXPIRED no retry recria o container', async () => {
    const ig = fakeInstagramOfficial({ getContainer: seq('EXPIRED', 'FINISHED') })
    const s = await publishSetup({ official: { ig } })
    await adminSql`update pipeline_card set external_container_id = 'velho' where id = ${s.cardId}`
    await publishCard(s.deps, data(s))
    expect(callsTo(ig, 'createContainer')).toHaveLength(1)
    expect((await cardRow(s.cardId)).publish_status).toBe('published')
  })

  it('crash depois do publish: container PUBLISHED recupera pela lista e publica uma vez só', async () => {
    let calls = 0
    const ig = fakeInstagramOfficial({
      publishContainer: async () => {
        calls++
        throw new OfficialApiError({ platform: 'instagram', status: 500, kind: 'transient' })
      },
      listRecentMedia: async () => [nowMedia()],
    })
    const s = await publishSetup({ official: { ig } })
    await expect(publishCard(s.deps, data(s))).rejects.toThrow()
    expect((await cardRow(s.cardId)).publish_state.publishCalledAt).toBeTruthy()
    expect((await cardRow(s.cardId)).publish_lease_until).toBeNull()
    // Retry: a Meta publicou apesar do erro.
    ig.getContainer = async () => ({ status: 'PUBLISHED', detail: null })
    await publishCard(s.deps, data(s))
    expect(calls).toBe(1)
    expect(await cardRow(s.cardId)).toMatchObject({ publish_status: 'published', published_external_id: '17920000000000001' })
  })

  it('PUBLISHED sem achar na lista → publish_unconfirmed', async () => {
    const ig = fakeInstagramOfficial({ getContainer: seq('PUBLISHED'), listRecentMedia: async () => [] })
    const s = await publishSetup({ official: { ig } })
    await adminSql`update pipeline_card set external_container_id = 'c-x' where id = ${s.cardId}`
    await publishCard(s.deps, data(s))
    expect((await cardRow(s.cardId)).publish_error_code).toBe('publish_unconfirmed')
    expect(callsTo(ig, 'publishContainer')).toHaveLength(0)
  })

  it('limite da Meta atingido → rate_limited sem criar container', async () => {
    const ig = fakeInstagramOfficial({ getPublishingLimit: async () => ({ used: 50, total: 100 }) })
    const s = await publishSetup({ official: { ig } })
    await publishCard(s.deps, data(s))
    expect(await cardRow(s.cardId)).toMatchObject({ publish_status: 'failed', publish_error_code: 'rate_limited' })
    expect((await cardRow(s.cardId)).publish_error).toMatch(/^Limite de 50 publicações em 24 h; tente depois de \d\d:\d\d$/)
    expect(callsTo(ig, 'createContainer')).toHaveLength(0)
  })

  it('Review Focus 2: 50 publicações em outra company na mesma conta do Instagram contam', async () => {
    const ext = `shared-${Date.now()}`
    const other = await publishSetup({ externalUserId: ext })
    await adminSql`
      insert into pipeline_card (company_id, title, platform, format, origin, published_at)
      select ${other.u.companyId}, 'p' || g, 'instagram', 'reel', 'web', now() - interval '1 hour'
      from generate_series(1, 50) g`
    const s = await publishSetup({ externalUserId: ext })
    await publishCard(s.deps, data(s))
    expect((await cardRow(s.cardId)).publish_error_code).toBe('rate_limited')
    expect(callsTo(s.ig, 'createContainer')).toHaveLength(0)
  })

  it('erro 190 → conexão expired e card connection_expired', async () => {
    const ig = fakeInstagramOfficial({
      createContainer: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 400, kind: 'auth', code: '190', subcode: '463' })
      },
    })
    const s = await publishSetup({ official: { ig } })
    await publishCard(s.deps, data(s))
    expect((await cardRow(s.cardId)).publish_error_code).toBe('connection_expired')
    const [c] = await adminSql`select status from platform_connection where id = ${s.connectionId}`
    expect(c!.status).toBe('expired')
  })

  it('card cancelado na fila → superseded sem tocar o card', async () => {
    const s = await publishSetup({})
    await adminSql`update pipeline_card set publish_status = 'none' where id = ${s.cardId}`
    await publishCard(s.deps, data(s))
    expect(await jobRow(s.jobId)).toMatchObject({ status: 'failed', error: 'superseded' })
    expect((await cardRow(s.cardId)).publish_status).toBe('none')
    expect(s.ig.calls).toHaveLength(0)
  })

  it('lease ocupado: espera o lease vencer em vez de gastar uma tentativa', async () => {
    const s = await publishSetup({})
    await adminSql`update pipeline_card set publish_lease_until = now() + interval '2 minutes' where id = ${s.cardId}`
    const waits: number[] = []
    s.deps.sleep = async (ms) => {
      waits.push(ms)
      // O outro worker morreu: o lease vence enquanto este espera.
      await adminSql`update pipeline_card set publish_lease_until = now() - interval '1 second' where id = ${s.cardId}`
    }
    await publishCard(s.deps, data(s))
    expect(waits[0]).toBeGreaterThan(100_000)
    expect(waits[0]).toBeLessThanOrEqual(301_000)
    expect((await cardRow(s.cardId)).publish_status).toBe('published')
  })

  it('lease ainda ocupado depois de esperar → lança (retry)', async () => {
    const s = await publishSetup({})
    await adminSql`update pipeline_card set publish_lease_until = now() + interval '5 minutes' where id = ${s.cardId}`
    s.deps.sleep = async () => {}
    await expect(publishCard(s.deps, data(s))).rejects.toThrow(/lease_busy/)
    expect(s.ig.calls).toHaveLength(0)
  })

  it('Canva com imagens desatualizadas → canvas_not_exported sem publicar; atualizadas publica', async () => {
    const jpg = { kind: 'image' as const, mime: 'image/jpeg' }
    const doc = newCanvas(SYSTEM_STYLES[0]!, '4:5', [{ layout: 'cover', fill: { title: 'Capa' } }, { layout: 'content' }])
    const stale = await publishSetup({ format: 'carousel', content: { caption: 'C' }, media: [jpg, jpg] })
    await adminSql`update pipeline_card set canvas = ${adminSql.json(doc as never)}, canvas_export = ${adminSql.json({ hash: 'velho', at: 'x', count: 2 })} where id = ${stale.cardId}`
    await publishCard(stale.deps, data(stale))
    expect((await cardRow(stale.cardId)).publish_error_code).toBe('canvas_not_exported')
    expect(callsTo(stale.ig, 'createContainer')).toHaveLength(0)

    const fresh = await publishSetup({ format: 'carousel', content: { caption: 'C' }, media: [jpg, jpg] })
    await adminSql`update pipeline_card set canvas = ${adminSql.json(doc as never)}, canvas_export = ${adminSql.json({ hash: canvasHash(doc), at: 'x', count: 2 })} where id = ${fresh.cardId}`
    await publishCard(fresh.deps, data(fresh))
    expect((await cardRow(fresh.cardId)).publish_status).toBe('published')
  })

  it('desconectou antes do publish → not_connected sem publicar', async () => {
    const holder: { id: string | null } = { id: null }
    const ig = fakeInstagramOfficial({
      getContainer: async () => {
        await adminSql`update platform_connection set status = 'revoked' where id = ${holder.id}`
        return { status: 'FINISHED', detail: null }
      },
    })
    const s = await publishSetup({ official: { ig } })
    holder.id = s.connectionId
    await publishCard(s.deps, data(s))
    expect((await cardRow(s.cardId)).publish_error_code).toBe('not_connected')
    expect(callsTo(ig, 'publishContainer')).toHaveLength(0)
  })

  it('sem conexão → not_connected; mídia faltando → not_publishable', async () => {
    const a = await publishSetup({ connect: false })
    await publishCard(a.deps, data(a))
    expect((await cardRow(a.cardId)).publish_error_code).toBe('not_connected')
    const b = await publishSetup({ media: [] })
    await publishCard(b.deps, data(b))
    expect(await cardRow(b.cardId)).toMatchObject({ publish_error_code: 'not_publishable' })
    expect((await cardRow(b.cardId)).publish_error).toContain('o reel precisa de 1 vídeo')
  })

  it('processando por 10 min → lança still_processing', async () => {
    const s = await publishSetup({ official: { ig: fakeInstagramOfficial({ getContainer: seq('IN_PROGRESS') }) } })
    await expect(publishCard(s.deps, data(s))).rejects.toThrow(/still_processing/)
    expect(callsTo(s.ig, 'getContainer').length).toBe(21)
    expect((await cardRow(s.cardId)).publish_status).toBe('publishing')
  })
})
