import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import { MAX_BATCH, type JobsPort } from '../../src/index.js'
import { TOOLS } from '../../src/mcp/index.js'
import { account, makeCaller, type U } from './helpers.js'

type PortCall = { method: keyof JobsPort; args: Record<string, any> }

const FOLLOW = 'use `get_job` com `wait_seconds: 60` para acompanhar'
const KIND: Record<keyof JobsPort, string> = {
  enqueueIngest: 'ingest_account',
  enqueueSync: 'sync_account',
  enqueueAnalyzeUrl: 'analyze_url',
  enqueueRedditSync: 'sync_reddit',
  enqueueReanalyze: 'reanalyze_post',
  enqueueSyncProfile: 'sync_profile',
}

let sql: Sql
let call: ReturnType<typeof makeCaller>
let calls: PortCall[] = []
let a: U
let b: U
const created: string[] = []

/** Fake do `JobsPort`: grava a chamada e cria a linha de `job` (como o port real), para o limite por minuto contar. */
const jobs = new Proxy({} as JobsPort, {
  get:
    (_t, method: keyof JobsPort) =>
    async (args: Record<string, any>) => {
      calls.push({ method, args })
      const [row] = await adminSql<{ id: string }[]>`
        insert into public.job (company_id, kind, account_id, origin, origin_detail, created_by)
        values (${args.companyId}, ${KIND[method]}, ${args.accountId ?? null}, ${args.origin}, ${args.originDetail}, ${args.createdBy})
        returning id`
      return { jobId: row!.id }
    },
})

async function post(companyId: string, accountId: string, over: { externalId?: string; status?: string } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, posted_at, views, analysis_status)
    values (${companyId}, ${accountId}, ${over.externalId ?? randomUUID()}, 'reel', now() - interval '1 day', 1000,
      ${over.status ?? 'pending'})
    returning id`
  return r!.id
}

async function card(companyId: string, content: Record<string, unknown>) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.pipeline_card (company_id, title, status, format, content, origin)
    values (${companyId}, 'Card', 'script', 'reel', ${adminSql.json(content as never)}, 'web') returning id`
  return r!.id
}

const cardCount = async (companyId: string) =>
  (await adminSql<{ n: number }[]>`select count(*)::int as n from public.pipeline_card where company_id = ${companyId}`)[0]!.n

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql, jobs)
  a = await createTestUser({ companyName: 'Acoes A' })
  b = await createTestUser({ companyName: `Acoes B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, b.userId)
})

beforeEach(() => {
  calls = []
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('anotações e descrições', () => {
  it('as destrutivas levam destructiveHint e pedem confirmação; as de coleta contam no limite', () => {
    const byName = Object.fromEntries(TOOLS.map((t) => [t.name, t]))
    for (const n of ['remove_account', 'delete_post', 'remove_subreddit', 'delete_pipeline_card']) {
      expect(byName[n]!.annotations.destructiveHint).toBe(true)
      expect(byName[n]!.description).toMatch(/confirm/i)
    }
    for (const n of ['add_account', 'sync_account', 'sync_profile', 'analyze_post_url', 'reanalyze_post', 'sync_reddit']) {
      expect(byName[n]!.collects).toBe(true)
    }
    for (const n of ['add_subreddit', 'create_pipeline_card', 'create_pipeline_cards', 'update_pipeline_card']) {
      expect(byName[n]).toBeDefined()
      expect(byName[n]!.collects).toBeFalsy()
    }
  })
})

describe('contas', () => {
  it('add_account grava origin mcp e originDetail do cliente na conta e no job', async () => {
    const res = await call('add_account', { account: '@NovoRival', kind: 'rival' }, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d.account).toMatchObject({ handle: 'novorival', kind: 'rival', origin: 'mcp', origin_detail: 'Claude' })
    const [row] = await adminSql`select origin, origin_detail, created_by from public.account where id = ${d.account.id}`
    expect(row).toMatchObject({ origin: 'mcp', origin_detail: 'Claude', created_by: a.userId })
    expect(calls).toEqual([
      {
        method: 'enqueueIngest',
        args: { companyId: a.companyId, accountId: d.account.id, origin: 'mcp', originDetail: 'Claude', createdBy: a.userId },
      },
    ])
    const [job] = await adminSql`select origin, origin_detail, created_by from public.job where id = ${d.job_id}`
    expect(job).toMatchObject({ origin: 'mcp', origin_detail: 'Claude', created_by: a.userId })
    expect(res.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)
  })

  it('add_account duplicado → account_exists, sem job', async () => {
    await account(a.companyId, 'rival', 'jaexiste')
    const res = await call('add_account', { account: 'jaexiste', kind: 'rival' }, a)
    expect(res._meta?.code).toBe('account_exists')
    expect(calls).toHaveLength(0)
  })

  it('sync_account por @ enfileira com o get_job no texto; conta de outra company → not_found', async () => {
    await account(a.companyId, 'rival', 'parasync')
    const res = await call('sync_account', { account: '@ParaSync' }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.job_id).toBeTruthy()
    expect(res.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)
    await account(b.companyId, 'rival', 'dob')
    expect((await call('sync_account', { account: 'dob' }, a))._meta?.code).toBe('not_found')
    expect(calls).toHaveLength(1)
  })

  it('sync_account com full: true enfileira ingest_account; repetir devolve o mesmo job', async () => {
    const id = await account(a.companyId, 'rival', 'paracompleta')
    await adminSql`update public.account set last_synced_at = now() where id = ${id}`
    const res = await call('sync_account', { account: 'paracompleta', full: true }, a)
    expect(res.isError).toBeUndefined()
    expect(res.content[0].text).toContain('Coleta completa de @paracompleta')
    expect(calls.map((c) => c.method)).toEqual(['enqueueIngest'])
    const again = await call('sync_account', { account: 'paracompleta', full: true }, a)
    expect(again.structuredContent.job_id).toBe(res.structuredContent.job_id)
    expect(calls).toHaveLength(1)
  })

  it('sync_profile por @ enfileira sync_profile, cita @handle e devolve job_id; outra company → not_found', async () => {
    await account(a.companyId, 'rival', 'paraperfil')
    const res = await call('sync_profile', { account: '@ParaPerfil' }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ handle: 'paraperfil', job_id: expect.any(String) })
    expect(res.content[0].text).toContain('@paraperfil')
    expect(res.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.method).toBe('enqueueSyncProfile')
    await account(b.companyId, 'rival', 'dob2')
    expect((await call('sync_profile', { account: 'dob2' }, a))._meta?.code).toBe('not_found')
  })

  it('11ª ação de coleta no minuto → rate_limited e nenhum job novo', async () => {
    const r = await createTestUser({ companyName: `Rate ${randomUUID().slice(0, 6)}` })
    created.push(r.userId)
    // Já coletada: cada chamada vira um sync_account novo (ingestão ativa seria reaproveitada).
    const loop = await account(r.companyId, 'rival', 'loop')
    await adminSql`update public.account set last_synced_at = now() where id = ${loop}`
    for (let i = 0; i < 10; i++) {
      const ok = await call('sync_account', { account: 'loop' }, r)
      expect(ok.isError).toBeUndefined()
    }
    const res = await call('sync_reddit', {}, r)
    expect(res.isError).toBe(true)
    expect(res._meta?.code).toBe('rate_limited')
    expect(calls).toHaveLength(10)
    const [n] = await adminSql<{ n: number }[]>`select count(*)::int as n from public.job where created_by = ${r.userId}`
    expect(n!.n).toBe(10)
  })

  it('remove_account por @ devolve o número de posts apagados', async () => {
    const id = await account(a.companyId, 'rival', 'removivel')
    await post(a.companyId, id)
    await post(a.companyId, id)
    const res = await call('remove_account', { account: '@Removivel' }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ account_id: id, handle: 'removivel', deleted_posts: 2 })
    expect(res.content[0].text).toContain('2')
    expect(await adminSql`select id from public.account where id = ${id}`).toHaveLength(0)
  })

  it('remove_account de conta de outra company → not_found e a conta fica', async () => {
    const id = await account(b.companyId, 'rival', 'naoapaga')
    expect((await call('remove_account', { account: id }, a))._meta?.code).toBe('not_found')
    expect((await call('remove_account', { account: 'naoapaga' }, a))._meta?.code).toBe('not_found')
    expect(await adminSql`select id from public.account where id = ${id}`).toHaveLength(1)
  })
})

describe('posts', () => {
  it('analyze_post_url de post já analisado devolve a análise sem enfileirar', async () => {
    const acc = await account(a.companyId, 'reference', 'autorref')
    const id = await post(a.companyId, acc, { externalId: 'JaFeito1', status: 'done' })
    await adminSql`
      insert into public.post_analysis (company_id, post_id, model, topic, spoken_hook, transcript)
      values (${a.companyId}, ${id}, 'gemini-x', 'Tema pronto', 'Hook pronto', 'transcrição')`
    const res = await call('analyze_post_url', { url: 'https://instagram.com/reel/JaFeito1/?igsh=abc' }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ job_id: null, post_id: id, already_analyzed: true })
    expect((res.structuredContent.analysis as Record<string, unknown>).topic).toBe('Tema pronto')
    expect(res.content[0].text).toMatch(/já/i)
    expect(calls).toHaveLength(0)
  })

  it('analyze_post_url de post LinkedIn share já analisado acha pela url', async () => {
    const creator = await creatorFor(a.companyId, 'reference')
    const [acc] = await adminSql<{ id: string }[]>`
      insert into public.account (company_id, creator_id, platform, kind, handle, origin)
      values (${a.companyId}, ${creator}, 'linkedin', 'reference', ${'li-' + randomUUID().slice(0, 8)}, 'web') returning id`
    // Guardado com o id de atividade, mas a url mantém o tipo real (share).
    const [p] = await adminSql<{ id: string }[]>`
      insert into public.post (company_id, account_id, platform, external_id, format, url, posted_at, analysis_status)
      values (${a.companyId}, ${acc!.id}, 'linkedin', '730000000000000009', 'text',
        'https://www.linkedin.com/feed/update/urn:li:share:7311111111111119/', now(), 'done') returning id`
    await adminSql`
      insert into public.post_analysis (company_id, post_id, model, topic, text_hook)
      values (${a.companyId}, ${p!.id}, 'gemini-x', 'Tema li', 'Hook li')`
    const res = await call('analyze_post_url', { url: 'https://www.linkedin.com/feed/update/urn:li:share:7311111111111119/' }, a)
    expect(res.structuredContent).toMatchObject({ already_analyzed: true, post_id: p!.id })
    expect(calls).toHaveLength(0)
  })

  it('analyze_post_url de post novo enfileira com a url normalizada', async () => {
    const res = await call('analyze_post_url', { url: 'https://www.instagram.com/reel/Novo123/?x=1' }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ already_analyzed: false, analysis: null })
    expect(res.structuredContent.job_id).toBeTruthy()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.args.url).toBe('https://www.instagram.com/p/Novo123/')
    expect(res.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)
    expect((await call('analyze_post_url', { url: 'https://example.com/x' }, a))._meta?.code).toBe('invalid_url')
  })

  it('reanalyze_post enfileira; post de outra company → not_found', async () => {
    const acc = await account(a.companyId, 'rival', 'reanalisa')
    const id = await post(a.companyId, acc, { status: 'failed' })
    const res = await call('reanalyze_post', { post_id: id }, a)
    expect(res.isError).toBeUndefined()
    expect(calls).toEqual([expect.objectContaining({ method: 'enqueueReanalyze' })])
    expect(res.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)
    const accB = await account(b.companyId, 'rival', 'reanalisab')
    const foreign = await post(b.companyId, accB)
    expect((await call('reanalyze_post', { post_id: foreign }, a))._meta?.code).toBe('not_found')
  })

  it('delete_post de post de outra company → not_found', async () => {
    const accB = await account(b.companyId, 'rival', 'postdob')
    const foreign = await post(b.companyId, accB)
    const res = await call('delete_post', { post_id: foreign }, a)
    expect(res.isError).toBe(true)
    expect(res._meta?.code).toBe('not_found')
    expect(await adminSql`select id from public.post where id = ${foreign}`).toHaveLength(1)

    const acc = await account(a.companyId, 'rival', 'postdea')
    const mine = await post(a.companyId, acc)
    const ok = await call('delete_post', { post_id: mine }, a)
    expect(ok.structuredContent).toMatchObject({ post_id: mine, deleted: true })
    expect(await adminSql`select id from public.post where id = ${mine}`).toHaveLength(0)
  })
})

describe('reddit', () => {
  it('add_subreddit, remove_subreddit por nome e sync_reddit', async () => {
    const add = await call('add_subreddit', { name: 'r/Marketing' }, a)
    expect(add.isError).toBeUndefined()
    expect(add.structuredContent.subreddit).toMatchObject({ name: 'marketing', origin: 'mcp', origin_detail: 'Claude' })
    expect((await call('add_subreddit', { name: 'marketing' }, a))._meta?.code).toBe('subreddit_exists')

    const sync = await call('sync_reddit', {}, a)
    expect(sync.structuredContent.job_id).toBeTruthy()
    expect(sync.content[0].text.trimEnd().endsWith(FOLLOW)).toBe(true)

    const del = await call('remove_subreddit', { subreddit: 'r/MARKETING' }, a)
    expect(del.structuredContent).toMatchObject({ name: 'marketing', deleted: true })
    expect((await call('remove_subreddit', { subreddit: 'marketing' }, a))._meta?.code).toBe('not_found')
  })
})

describe('pipeline', () => {
  const full = { spoken_hook: 'oi', on_screen_hook: 'tela', beats: ['a', 'b'], cta: 'segue', recording_notes: 'luz' }

  it('create_pipeline_card deduz a fonte do post e grava origin mcp', async () => {
    const acc = await account(a.companyId, 'rival', 'fonte')
    const src = await post(a.companyId, acc)
    const res = await call(
      'create_pipeline_card',
      { title: 'Ideia do rival', platform: 'instagram', format: 'reel', source_post_id: src, content: { spoken_hook: 'gancho' } },
      a,
    )
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({
      title: 'Ideia do rival', status: 'idea', platform: 'instagram', format: 'reel', source_type: 'rival', source_post_id: src,
      origin: 'mcp', origin_detail: 'Claude',
    })
    expect((res.structuredContent.content as Record<string, unknown>).spoken_hook).toBe('gancho')
  })

  it('update_pipeline_card com content parcial preserva as outras chaves', async () => {
    const id = await card(a.companyId, full)
    const res = await call('update_pipeline_card', { card_id: id, content: { cta: 'novo cta' } }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.content).toEqual({ ...full, cta: 'novo cta' })
    const [row] = await adminSql`select content from public.pipeline_card where id = ${id}`
    expect(row!.content).toEqual({ ...full, cta: 'novo cta' })
  })

  it('update_pipeline_card com content inválido → invalid_content com o caminho do erro', async () => {
    const id = await card(a.companyId, full)
    const res = await call('update_pipeline_card', { card_id: id, content: { beats: 'não é lista' } }, a)
    expect(res.isError).toBe(true)
    expect(res._meta?.code).toBe('invalid_content')
    expect(res._meta?.detail).toMatch(/^beats/)
    expect(res.content[0].text).toContain('beats')
    const [row] = await adminSql`select content from public.pipeline_card where id = ${id}`
    expect(row!.content).toEqual(full)
  })

  it('update_pipeline_card liga o post publicado e muda o status', async () => {
    const own = await account(a.companyId, 'own', 'minha')
    const pub = await post(a.companyId, own)
    const id = await card(a.companyId, full)
    const res = await call('update_pipeline_card', { card_id: id, published_post_id: pub, title: 'Publicado' }, a)
    expect(res.structuredContent).toMatchObject({ status: 'published', published_post_id: pub, title: 'Publicado' })
  })

  it('create_pipeline_cards com 11 itens → invalid_body', async () => {
    const before = await cardCount(a.companyId)
    const cards = Array.from({ length: 11 }, (_, i) => ({ title: `C${i}`, platform: 'instagram', format: 'reel' }))
    const res = await call('create_pipeline_cards', { cards }, a)
    expect(res._meta?.code).toBe('invalid_body')
    expect(await cardCount(a.companyId)).toBe(before)
  })

  it('create_pipeline_cards é tudo ou nada: um item inválido não cria nenhum e o erro diz o índice', async () => {
    const before = await cardCount(a.companyId)
    const res = await call(
      'create_pipeline_cards',
      {
        cards: [
          { title: 'Ok 1', platform: 'instagram', format: 'reel' },
          { title: 'Ruim', platform: 'instagram', format: 'carousel', content: { slides: 'x' } },
          { title: 'Ok 3', platform: 'instagram', format: 'reel' },
        ],
      },
      a,
    )
    expect(res._meta?.code).toBe('invalid_content')
    expect(res._meta?.detail).toMatch(/^cards\.1\.content\.slides/)
    expect(await cardCount(a.companyId)).toBe(before)

    const accB = await account(b.companyId, 'rival', 'cardsb')
    const foreign = await post(b.companyId, accB)
    const bad = await call(
      'create_pipeline_cards',
      { cards: [{ title: 'Ok', platform: 'instagram', format: 'reel' }, { title: 'Alheio', platform: 'instagram', format: 'reel', source_post_id: foreign }] },
      a,
    )
    expect(bad._meta?.code).toBe('not_found')
    expect(bad._meta?.detail).toMatch(/cards\.1/)
    expect(await cardCount(a.companyId)).toBe(before)

    const ok = await call(
      'create_pipeline_cards',
      { cards: [{ title: 'Lote 1', platform: 'instagram', format: 'reel' }, { title: 'Lote 2', platform: 'instagram', format: 'carousel', status: 'script' }] },
      a,
    )
    expect(ok.isError).toBeUndefined()
    const list = ok.structuredContent.cards as Record<string, any>[]
    expect(list.map((c) => c.title)).toEqual(['Lote 1', 'Lote 2'])
    expect(list[1]).toMatchObject({ status: 'script', platform: 'instagram', format: 'carousel', origin: 'mcp' })
    expect(await cardCount(a.companyId)).toBe(before + 2)
  })

  it('create_pipeline_cards põe o lote no topo de cada coluna na ordem listada; acima de MAX_BATCH → invalid_body', async () => {
    const c = await createTestUser({ companyName: `Ordem ${randomUUID().slice(0, 6)}` })
    created.push(c.userId)
    await call('create_pipeline_card', { title: 'Antigo', platform: 'instagram', format: 'reel' }, c)
    const res = await call(
      'create_pipeline_cards',
      {
        cards: [
          { title: 'Primeiro', platform: 'instagram', format: 'reel' },
          { title: 'Roteiro A', platform: 'instagram', format: 'reel', status: 'script' },
          { title: 'Segundo', platform: 'instagram', format: 'reel' },
          { title: 'Terceiro', platform: 'instagram', format: 'carousel' },
          { title: 'Roteiro B', platform: 'instagram', format: 'reel', status: 'script' },
        ],
      },
      c,
    )
    expect(res.isError).toBeUndefined()
    const column = async (status: string) =>
      (
        await adminSql<{ title: string }[]>`
          select title from public.pipeline_card where company_id = ${c.companyId} and status = ${status} order by position`
      ).map((r) => r.title)
    expect(await column('idea')).toEqual(['Primeiro', 'Segundo', 'Terceiro', 'Antigo'])
    expect(await column('script')).toEqual(['Roteiro A', 'Roteiro B'])

    expect(MAX_BATCH).toBe(10)
    const tooMany = Array.from({ length: MAX_BATCH + 1 }, (_, i) => ({ title: `C${i}`, platform: 'instagram', format: 'reel' }))
    expect((await call('create_pipeline_cards', { cards: tooMany }, c))._meta?.code).toBe('invalid_body')
  })

  it('delete_pipeline_card apaga; card de outra company → not_found', async () => {
    const mine = await card(a.companyId, {})
    const res = await call('delete_pipeline_card', { card_id: mine }, a)
    expect(res.structuredContent).toMatchObject({ card_id: mine, deleted: true })
    const foreign = await card(b.companyId, {})
    expect((await call('delete_pipeline_card', { card_id: foreign }, a))._meta?.code).toBe('not_found')
    expect(await adminSql`select id from public.pipeline_card where id = ${foreign}`).toHaveLength(1)
  })
})
