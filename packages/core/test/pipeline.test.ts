import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import {
  ActionError,
  adaptPipelineCard,
  createPipelineCard,
  deletePipelineCard,
  parseContent,
  reorderPipelineCard,
  updatePipelineCard,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
const created: string[] = []

// O pipeline não usa a fila: um port que falha se for chamado.
const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('pipeline não enfileira')),
})

beforeAll(() => {
  sql = createSql(databaseUrl)
  deps = { sql, jobs: noJobs }
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}

function ctxOf(u: U, origin: RequestContext['origin'] = 'web', originDetail: string | null = null): RequestContext {
  return { userId: u.userId, companyId: u.companyId, isPlatformAdmin: false, actingAsAdmin: false, origin, originDetail }
}

async function insertPost(u: U, kind: 'own' | 'rival' | 'reference', platform: 'instagram' | 'linkedin' = 'instagram'): Promise<string> {
  const [acc] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, platform, kind, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, kind)}, ${platform}, ${kind}, ${`${kind}-${randomUUID().slice(0, 8)}`}, 'web')
    returning id
  `
  const [post] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, platform, external_id, format)
    values (${u.companyId}, ${acc!.id}, ${platform}, ${randomUUID()}, ${platform === 'linkedin' ? 'text' : 'reel'})
    returning id
  `
  return post!.id
}

async function insertRedditPost(u: U): Promise<string> {
  const [sub] = await adminSql<{ id: string }[]>`
    insert into public.subreddit (company_id, name, origin)
    values (${u.companyId}, ${`sub${randomUUID().slice(0, 8)}`}, 'web')
    returning id
  `
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.reddit_post (company_id, subreddit_id, external_id, title)
    values (${u.companyId}, ${sub!.id}, ${randomUUID()}, 'Pauta do Reddit')
    returning id
  `
  return row!.id
}

async function expectActionError(p: Promise<unknown>, code: ActionError['code']) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  expect((err as ActionError).code).toBe(code)
}

describe('parseContent', () => {
  it('preenche os defaults de cada formato', () => {
    expect(parseContent('reel', {})).toEqual({
      spoken_hook: null,
      on_screen_hook: null,
      beats: [],
      cta: null,
      recording_notes: null,
      caption: null,
    })
    expect(parseContent('carousel', {})).toEqual({ slides: [], cta: null, caption: null })
  })

  it('chave de outro formato → invalid_content', () => {
    for (const [format, content] of [
      ['reel', { slides: [] }],
      ['carousel', { slides: [{ title: 1 }] }],
      ['carousel', 'não é objeto'],
    ] as const) {
      let err: unknown
      try {
        parseContent(format, content)
      } catch (e) {
        err = e
      }
      expect(err).toBeInstanceOf(ActionError)
      expect((err as ActionError).code).toBe('invalid_content')
    }
  })
})

describe('createPipelineCard', () => {
  it('cria card free no topo da coluna idea com origin do ctx', async () => {
    const u = await user()
    const first = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'Primeira', format: 'reel' })
    expect(first).toMatchObject({
      companyId: u.companyId,
      status: 'idea',
      format: 'reel',
      sourceType: 'free',
      position: 0,
      origin: 'web',
      originDetail: null,
      createdBy: u.userId,
      content: { spoken_hook: null, on_screen_hook: null, beats: [], cta: null, recording_notes: null, caption: null },
    })
    const second = await createPipelineCard(deps, ctxOf(u, 'mcp', 'ChatGPT'), { platform: 'instagram', title: 'Segunda', format: 'carousel' })
    expect(second.position).toBeLessThan(first.position)
    expect(second).toMatchObject({ origin: 'mcp', originDetail: 'ChatGPT', content: { slides: [], cta: null, caption: null } })

    // Outra coluna começa do zero.
    const script = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'Roteiro', format: 'reel', status: 'script' })
    expect(script.position).toBe(0)
  })

  it('card a partir de post de rival grava source_type rival e source_post_id', async () => {
    const u = await user()
    const postId = await insertPost(u, 'rival')
    const card = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'Da rival', format: 'reel', sourcePostId: postId })
    expect(card).toMatchObject({ sourceType: 'rival', sourcePostId: postId, sourceRedditPostId: null })

    const own = await createPipelineCard(deps, ctxOf(u), {
      platform: 'instagram',
      title: 'Do meu',
      format: 'reel',
      sourcePostId: await insertPost(u, 'own'),
    })
    expect(own.sourceType).toBe('own')

    const redditId = await insertRedditPost(u)
    const reddit = await createPipelineCard(deps, ctxOf(u), {
      platform: 'instagram',
      title: 'Do Reddit',
      format: 'carousel',
      sourceRedditPostId: redditId,
    })
    expect(reddit).toMatchObject({ sourceType: 'reddit', sourceRedditPostId: redditId, sourcePostId: null })
  })

  it('fonte de outra company → not_found; as duas fontes → invalid_body', async () => {
    const a = await user()
    const b = await user()
    const theirs = await insertPost(b, 'rival')
    await expectActionError(
      createPipelineCard(deps, ctxOf(a), { platform: 'instagram', title: 'X', format: 'reel', sourcePostId: theirs }),
      'not_found',
    )
    await expectActionError(
      createPipelineCard(deps, ctxOf(a), { platform: 'instagram', title: 'X', format: 'reel', sourceRedditPostId: await insertRedditPost(b) }),
      'not_found',
    )
    await expectActionError(
      createPipelineCard(deps, ctxOf(a), { platform: 'instagram', title: 'X', format: 'reel', sourcePostId: 'nao-e-uuid' }),
      'not_found',
    )
    await expectActionError(
      createPipelineCard(deps, ctxOf(a), {
        platform: 'instagram',
        title: 'X',
        format: 'reel',
        sourcePostId: await insertPost(a, 'rival'),
        sourceRedditPostId: await insertRedditPost(a),
      }),
      'invalid_body',
    )
  })

  it('content inválido para o formato → invalid_content', async () => {
    const u = await user()
    await expectActionError(
      createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'X', format: 'reel', content: { slides: [] } }),
      'invalid_content',
    )
    const rows = await adminSql`select id from public.pipeline_card where company_id = ${u.companyId}`
    expect(rows).toHaveLength(0)
  })
})

describe('updatePipelineCard', () => {
  it('update faz merge raso do content', async () => {
    const u = await user()
    const card = await createPipelineCard(deps, ctxOf(u), {
      platform: 'instagram',
      title: 'Reel',
      format: 'reel',
      content: { spoken_hook: 'Você está errando isso', beats: ['um'] },
    })
    const updated = await updatePipelineCard(deps, ctxOf(u), card.id, { content: { cta: 'Comenta EU' } })
    expect(updated.content).toEqual({
      spoken_hook: 'Você está errando isso',
      on_screen_hook: null,
      beats: ['um'],
      cta: 'Comenta EU',
      recording_notes: null,
      caption: null,
    })
    await expectActionError(
      updatePipelineCard(deps, ctxOf(u), card.id, { content: { slides: [] } }),
      'invalid_content',
    )
  })

  it('trocar format sem content usa o default do novo formato', async () => {
    const u = await user()
    const card = await createPipelineCard(deps, ctxOf(u), {
      platform: 'instagram',
      title: 'Reel',
      format: 'reel',
      content: { spoken_hook: 'gancho' },
    })
    const toCarousel = await updatePipelineCard(deps, ctxOf(u), card.id, { format: 'carousel', title: 'Carrossel' })
    expect(toCarousel).toMatchObject({ format: 'carousel', title: 'Carrossel', content: { slides: [], cta: null, caption: null } })

    const back = await updatePipelineCard(deps, ctxOf(u), card.id, { format: 'reel', content: { cta: 'segue' } })
    expect(back.content).toEqual({
      spoken_hook: null,
      on_screen_hook: null,
      beats: [],
      cta: 'segue',
      recording_notes: null,
      caption: null,
    })
  })

  it('expectedUpdatedAt velho → conflict', async () => {
    const u = await user()
    const card = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'Card', format: 'reel' })
    const first = await updatePipelineCard(deps, ctxOf(u), card.id, {
      title: 'Editado',
      expectedUpdatedAt: card.updatedAt.toISOString(),
    })
    expect(first.title).toBe('Editado')
    expect(first.updatedAt.getTime()).toBeGreaterThanOrEqual(card.updatedAt.getTime())

    await expectActionError(
      updatePipelineCard(deps, ctxOf(u), card.id, { title: 'Velho', expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }),
      'conflict',
    )
    const [row] = await adminSql`select title from public.pipeline_card where id = ${card.id}`
    expect(row!.title).toBe('Editado')

    // O valor devolvido pela última escrita serve para a próxima.
    const second = await updatePipelineCard(deps, ctxOf(u), card.id, {
      title: 'De novo',
      expectedUpdatedAt: first.updatedAt.toISOString(),
    })
    expect(second.title).toBe('De novo')
  })

  it('ligar published_post_id de post own move para published; null desliga', async () => {
    const u = await user()
    const card = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'Pronto', format: 'reel', status: 'ready' })
    const postId = await insertPost(u, 'own')
    const linked = await updatePipelineCard(deps, ctxOf(u), card.id, { publishedPostId: postId })
    expect(linked).toMatchObject({ publishedPostId: postId, status: 'published' })

    const unlinked = await updatePipelineCard(deps, ctxOf(u), card.id, { publishedPostId: null, status: 'ready' })
    expect(unlinked).toMatchObject({ publishedPostId: null, status: 'ready' })
  })

  it('PATCH que muda a coluna põe o card no topo dela; mesma coluna mantém a posição', async () => {
    const u = await user()
    const s1 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 's1', format: 'reel', status: 'script' })
    const s2 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 's2', format: 'reel', status: 'script' })
    const idea = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'i', format: 'reel' })
    await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'i2', format: 'reel' })

    const toScript = await updatePipelineCard(deps, ctxOf(u), idea.id, { status: 'script' })
    expect(toScript).toMatchObject({ status: 'script', position: Math.min(s1.position, s2.position) - 1 })

    const p1 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'p1', format: 'reel', status: 'published' })
    const linked = await updatePipelineCard(deps, ctxOf(u), s1.id, { publishedPostId: await insertPost(u, 'own') })
    expect(linked).toMatchObject({ status: 'published', position: p1.position - 1 })

    const same = await updatePipelineCard(deps, ctxOf(u), s2.id, { status: 'script', title: 'renomeado' })
    expect(same).toMatchObject({ status: 'script', title: 'renomeado', position: s2.position })
  })

  it('ligar post de rival ou de outra company → invalid_post', async () => {
    const a = await user()
    const b = await user()
    const card = await createPipelineCard(deps, ctxOf(a), { platform: 'instagram', title: 'Card', format: 'reel' })
    await expectActionError(
      updatePipelineCard(deps, ctxOf(a), card.id, { publishedPostId: await insertPost(a, 'rival') }),
      'invalid_post',
    )
    await expectActionError(
      updatePipelineCard(deps, ctxOf(a), card.id, { publishedPostId: await insertPost(b, 'own') }),
      'invalid_post',
    )
    await expectActionError(
      updatePipelineCard(deps, ctxOf(a), card.id, { publishedPostId: 'nao-e-uuid' }),
      'invalid_post',
    )
  })
})

describe('post publicado de outra rede', () => {
  it('card do Instagram não liga post do LinkedIn (e vice-versa) → invalid_post com detalhe', async () => {
    const u = await user()
    const ig = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'IG', format: 'reel' })
    const li = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'LI', format: 'text' })
    const liPost = await insertPost(u, 'own', 'linkedin')
    const igPost = await insertPost(u, 'own', 'instagram')
    await expect(updatePipelineCard(deps, ctxOf(u), ig.id, { publishedPostId: liPost })).rejects.toMatchObject({
      code: 'invalid_post',
      message: expect.stringContaining('linkedin'),
    })
    await expectActionError(updatePipelineCard(deps, ctxOf(u), li.id, { publishedPostId: igPost }), 'invalid_post')
    const ok = await updatePipelineCard(deps, ctxOf(u), li.id, { publishedPostId: liPost })
    expect(ok).toMatchObject({ status: 'published', publishedPostId: liPost })
  })
})

describe('reorderPipelineCard', () => {
  it('reorder entre dois cards fica entre as posições', async () => {
    const u = await user()
    // Criados em ordem: o último fica no topo (c3, c2, c1).
    const c1 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: '1', format: 'reel' })
    const c2 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: '2', format: 'reel' })
    const c3 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: '3', format: 'reel' })

    // c1 vai para entre c3 (acima) e c2 (abaixo).
    const moved = await reorderPipelineCard(deps, ctxOf(u), c1.id, {
      status: 'idea',
      beforeCardId: c3.id,
      afterCardId: c2.id,
    })
    expect(moved.position).toBeGreaterThan(c3.position)
    expect(moved.position).toBeLessThan(c2.position)

    // Só vizinho de baixo: fica acima dele.
    const top = await reorderPipelineCard(deps, ctxOf(u), c2.id, { status: 'idea', afterCardId: c3.id })
    expect(top.position).toBe(c3.position - 1)

    // Outra coluna, com vizinho de cima só.
    const s1 = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 's1', format: 'reel', status: 'script' })
    const toScript = await reorderPipelineCard(deps, ctxOf(u), c3.id, { status: 'script', beforeCardId: s1.id })
    expect(toScript).toMatchObject({ status: 'script', position: s1.position + 1 })

    // Coluna vazia, sem vizinhos.
    const ready = await reorderPipelineCard(deps, ctxOf(u), c3.id, { status: 'ready' })
    expect(ready).toMatchObject({ status: 'ready', position: 0 })
  })

  it('vizinho de outra coluna → not_found', async () => {
    const u = await user()
    const idea = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'i', format: 'reel' })
    const script = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 's', format: 'reel', status: 'script' })
    await expectActionError(
      reorderPipelineCard(deps, ctxOf(u), idea.id, { status: 'ready', beforeCardId: script.id }),
      'not_found',
    )
  })
})

describe('outra company', () => {
  it('card de outra company → not_found em update/move/delete', async () => {
    const a = await user()
    const b = await user()
    const theirs = await createPipelineCard(deps, ctxOf(b), { platform: 'instagram', title: 'Delas', format: 'reel' })
    const mine = await createPipelineCard(deps, ctxOf(a), { platform: 'instagram', title: 'Meu', format: 'reel' })

    await expectActionError(updatePipelineCard(deps, ctxOf(a), theirs.id, { title: 'x' }), 'not_found')
    await expectActionError(reorderPipelineCard(deps, ctxOf(a), theirs.id, { status: 'script' }), 'not_found')
    await expectActionError(
      reorderPipelineCard(deps, ctxOf(a), mine.id, { status: 'idea', beforeCardId: theirs.id }),
      'not_found',
    )
    await expectActionError(deletePipelineCard(deps, ctxOf(a), theirs.id), 'not_found')
    await expectActionError(deletePipelineCard(deps, ctxOf(a), 'nao-e-uuid'), 'not_found')

    await deletePipelineCard(deps, ctxOf(b), theirs.id)
    expect(await adminSql`select id from public.pipeline_card where id = ${theirs.id}`).toHaveLength(0)
  })
})

describe('cards por rede e irmãos', () => {
  it('cria card do LinkedIn em text com defaults', async () => {
    const u = await user()
    const c = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'Post', format: 'text' })
    expect(c).toMatchObject({
      platform: 'linkedin',
      format: 'text',
      siblingGroupId: null,
      content: { hook: null, body: null, cta: null, hashtags: [] },
    })
    const img = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'Img', format: 'image' })
    expect(img.content).toEqual({ hook: null, body: null, cta: null, hashtags: [], image_brief: null })
    const doc = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'Doc', format: 'document' })
    expect(doc.content).toEqual({ slides: [], cta: null, caption: null })
    const vid = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'Vid', format: 'video' })
    expect(vid.content).toMatchObject({ spoken_hook: null, beats: [] })
  })

  it('formato fora da rede → invalid_format', async () => {
    const u = await user()
    await expectActionError(
      createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'X', format: 'reel' }),
      'invalid_format',
    )
    await expectActionError(
      createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'X', format: 'text' }),
      'invalid_format',
    )
  })

  it('adapta para outra rede e liga os irmãos', async () => {
    const u = await user()
    const orig = await createPipelineCard(deps, ctxOf(u), {
      platform: 'instagram',
      title: 'Ideia',
      format: 'reel',
      status: 'script',
      content: { spoken_hook: 'oi' },
    })
    const sib = await adaptPipelineCard(deps, ctxOf(u, 'mcp', 'x'), { cardId: orig.id, platform: 'linkedin', format: 'text' })
    expect(sib).toMatchObject({
      platform: 'linkedin',
      format: 'text',
      title: 'Ideia',
      status: 'idea',
      origin: 'mcp',
      content: { hook: null, body: null, cta: null, hashtags: [] },
    })
    expect(sib.siblingGroupId).not.toBeNull()
    const [again] = await adminSql<{ sibling_group_id: string }[]>`select sibling_group_id from public.pipeline_card where id = ${orig.id}`
    expect(again!.sibling_group_id).toBe(sib.siblingGroupId)

    // Terceiro irmão reaproveita o grupo.
    const third = await adaptPipelineCard(deps, ctxOf(u), { cardId: sib.id, platform: 'instagram', format: 'carousel' })
    expect(third.siblingGroupId).toBe(sib.siblingGroupId)
  })

  it('adaptar para a mesma rede → invalid_format; formato errado também', async () => {
    const u = await user()
    const orig = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'I', format: 'reel' })
    await expectActionError(
      adaptPipelineCard(deps, ctxOf(u), { cardId: orig.id, platform: 'instagram', format: 'carousel' }),
      'invalid_format',
    )
    await expectActionError(
      adaptPipelineCard(deps, ctxOf(u), { cardId: orig.id, platform: 'linkedin', format: 'reel' }),
      'invalid_format',
    )
    await expectActionError(
      adaptPipelineCard(deps, ctxOf(u), { cardId: randomUUID(), platform: 'linkedin', format: 'text' }),
      'not_found',
    )
  })

  it('apagar um irmão mantém o outro com o grupo', async () => {
    const u = await user()
    const orig = await createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'I', format: 'reel' })
    const sib = await adaptPipelineCard(deps, ctxOf(u), { cardId: orig.id, platform: 'linkedin', format: 'text' })
    await deletePipelineCard(deps, ctxOf(u), orig.id)
    const [left] = await adminSql<{ sibling_group_id: string }[]>`select sibling_group_id from public.pipeline_card where id = ${sib.id}`
    expect(left!.sibling_group_id).toBe(sib.siblingGroupId)
  })

  it('update de format inválido para a rede → invalid_format; platform não muda', async () => {
    const u = await user()
    const c = await createPipelineCard(deps, ctxOf(u), { platform: 'linkedin', title: 'L', format: 'text' })
    await expectActionError(updatePipelineCard(deps, ctxOf(u), c.id, { format: 'reel' }), 'invalid_format')
    const img = await updatePipelineCard(deps, ctxOf(u), c.id, { format: 'image' })
    expect(img).toMatchObject({ platform: 'linkedin', format: 'image' })
    const merged = await updatePipelineCard(deps, ctxOf(u), c.id, { content: { hook: 'h', hashtags: ['a'] } })
    expect(merged.content).toMatchObject({ hook: 'h', hashtags: ['a'], image_brief: null })
  })
})

describe('research e parentCardId', () => {
  const mk = (u: U, extra: Record<string, unknown> = {}) =>
    createPipelineCard(deps, ctxOf(u), { platform: 'instagram', title: 'C', format: 'reel', ...extra })

  it('cria com research e parentCardId', async () => {
    const u = await user()
    const parent = await mk(u)
    const child = await mk(u, { research: 'pesquisa', parentCardId: parent.id })
    expect(child).toMatchObject({ research: 'pesquisa', parentCardId: parent.id })
    expect(parent.research).toBe('')
    expect(parent.parentCardId).toBeNull()
  })

  it('parentCardId de outra company ou inexistente → not_found (detail parent_card_id)', async () => {
    const u = await user()
    const other = await user()
    const foreign = await mk(other)
    for (const id of [foreign.id, randomUUID()]) {
      const err = await mk(u, { parentCardId: id }).then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(ActionError)
      expect(err).toMatchObject({ code: 'not_found', detail: 'parent_card_id' })
    }
  })

  it('appendResearch sobre vazio grava só o texto; sobre "a" junta com separador', async () => {
    const u = await user()
    const c = await mk(u)
    const one = await updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: 'a' })
    expect(one.research).toBe('a')
    const two = await updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: 'b' })
    expect(two.research).toBe('a\n\n---\n\nb')
  })

  it('appendResearch é idempotente: o mesmo texto duas vezes deixa uma cópia só', async () => {
    const u = await user()
    const c = await mk(u, { research: 'base' })
    const one = await updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: ' novo ' })
    expect(one.research).toBe('base\n\n---\n\nnovo')
    const two = await updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: 'novo' })
    expect(two.research).toBe('base\n\n---\n\nnovo')
  })

  it('research só com espaços vira vazio', async () => {
    const u = await user()
    const c = await mk(u, { research: 'a' })
    const r = await updatePipelineCard(deps, ctxOf(u), c.id, { research: '   \n' })
    expect(r.research).toBe('')
  })

  it('appendResearch só com espaços não muda nada', async () => {
    const u = await user()
    const c = await mk(u, { research: 'a' })
    const same = await updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: '  \n ' })
    expect(same.research).toBe('a')
  })

  it('research substitui; research + appendResearch → invalid_body; acima de 50 000 → invalid_body', async () => {
    const u = await user()
    const c = await mk(u, { research: 'velha' })
    const r = await updatePipelineCard(deps, ctxOf(u), c.id, { research: 'nova' })
    expect(r.research).toBe('nova')
    await expectActionError(updatePipelineCard(deps, ctxOf(u), c.id, { research: 'x', appendResearch: 'y' }), 'invalid_body')
    await expectActionError(updatePipelineCard(deps, ctxOf(u), c.id, { research: 'x'.repeat(50_001) }), 'invalid_body')
    await expectActionError(mk(u, { research: 'x'.repeat(50_001) }), 'invalid_body')
    await expectActionError(updatePipelineCard(deps, ctxOf(u), c.id, { research: 'x'.repeat(49_999) }).then(() =>
      updatePipelineCard(deps, ctxOf(u), c.id, { appendResearch: 'yy' })), 'invalid_body')
    const ok = await updatePipelineCard(deps, ctxOf(u), c.id, { research: 'x'.repeat(50_000) })
    expect(ok.research).toHaveLength(50_000)
  })

  it('adaptPipelineCard copia research', async () => {
    const u = await user()
    const orig = await mk(u, { research: 'base' })
    const sib = await adaptPipelineCard(deps, ctxOf(u), { cardId: orig.id, platform: 'linkedin', format: 'text' })
    expect(sib.research).toBe('base')
  })

  it('apagar o pai deixa o filho com parentCardId null', async () => {
    const u = await user()
    const parent = await mk(u)
    const child = await mk(u, { parentCardId: parent.id })
    await deletePipelineCard(deps, ctxOf(u), parent.id)
    const [row] = await adminSql<{ parent_card_id: string | null }[]>`select parent_card_id from public.pipeline_card where id = ${child.id}`
    expect(row!.parent_card_id).toBeNull()
  })
})
