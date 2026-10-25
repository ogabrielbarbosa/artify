import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { OfficialApiError, type IgComment, type IgMedia } from '@repo/integrations'
import { COMMENTS_SCOPE } from '../src/config.js'
import { enqueueCollectComments } from '../src/enqueue.js'
import { cancelJob } from '../src/cancel.js'
import { collectComments } from '../src/handlers/collect-comments.js'
import { callsTo, fakeConnections, fakeInstagramOfficial, useTestKeys } from './fakes-official.js'
import { endTestSql, FIXED_NOW, fakeAI, fakeDeps, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany } from './helpers.js'
import { insertConnection } from './publish-helpers.js'

useTestKeys()

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const DAY = 24 * 3600 * 1000
const OWNER = '17841499999999999'
let seq = 0

const media = (over: Partial<IgMedia> = {}): IgMedia => ({
  id: `m-${++seq}-${Date.now()}`,
  shortcode: `SC${seq}x${Date.now()}`,
  permalink: 'https://www.instagram.com/p/x/',
  timestamp: new Date(FIXED_NOW.getTime() - 2 * DAY),
  caption: 'Legenda do post sobre automação',
  mediaType: 'VIDEO',
  mediaProductType: 'REELS',
  thumbnailUrl: null,
  mediaUrl: null,
  commentsCount: 3,
  ...over,
})
const comment = (text: string, over: Partial<IgComment> = {}): IgComment => ({
  id: `c-${++seq}-${Date.now()}`,
  text,
  timestamp: new Date(FIXED_NOW.getTime() - DAY + seq * 1000),
  likeCount: 1,
  hidden: false,
  fromId: `f-${seq}`,
  username: `u${seq}`,
  parentId: null,
  ...over,
})

/** Linhas `cN (...) texto` do prompt → mapa ref → texto. */
function refsOf(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split('\n')) {
    const m = /^(c\d+) \([^)]*\) (.*)$/.exec(line)
    if (m) out.set(m[1]!, m[2]!)
  }
  return out
}
function questionRefs(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split('\n')) {
    const m = /^(q\d+) \[[^\]]*\] (.*)$/.exec(line)
    if (m) out.set(m[2]!, m[1]!)
  }
  return out
}

/** Gemini falso: agrupa os comentários que contêm "whatsapp" e os que contêm "grátis". */
function groupingAI(calls: string[] = []) {
  return fakeAI({
    structured: (async ({ text }: { text: string }) => {
      calls.push(text)
      const refs = refsOf(text)
      const qs = questionRefs(text)
      const pick = (word: string) => [...refs].filter(([, t]) => t.toLowerCase().includes(word)).map(([r]) => r)
      const questions = []
      const wa = pick('whatsapp')
      if (wa.length) questions.push({ existing: qs.get('Como conectar o Claude no WhatsApp?') ?? null, text: 'Como conectar o Claude no WhatsApp?', kind: 'question', comment_refs: wa })
      const free = pick('grátis')
      if (free.length) questions.push({ existing: null, text: 'Isso não funciona no plano grátis', kind: 'objection', comment_refs: free })
      return { questions, ignored_refs: [] }
    }) as never,
  })
}

async function setup(o: { scopes?: string[]; medias?: IgMedia[]; comments?: Record<string, IgComment[]> | ((id: string) => Promise<IgComment[]>); connect?: boolean } = {}) {
  const u = await newCompany()
  const accountId = await insertAccount(u, { handle: 'ogabarbosa' })
  let connectionId: string | null = null
  if (o.connect !== false) {
    connectionId = await insertConnection(u, accountId, 'instagram', {
      externalUserId: `${OWNER}${seq++}`,
      scopes: o.scopes ?? [COMMENTS_SCOPE],
    })
  }
  const [conn] = connectionId
    ? await adminSql<{ external_user_id: string }[]>`select external_user_id from platform_connection where id = ${connectionId}`
    : []
  const medias = o.medias ?? [media()]
  const byMedia = o.comments ?? {}
  const ig = fakeInstagramOfficial({
    listRecentMedia: async () => medias,
    listComments: async (id: string) => (typeof byMedia === 'function' ? byMedia(id) : (byMedia[id] ?? [])),
  })
  const conns = fakeConnections({ ig })
  const [job] = await adminSql<{ id: string }[]>`
    insert into job (company_id, kind, account_id, origin) values (${u.companyId}, 'collect_comments', ${accountId}, 'automation')
    returning id`
  return { u, accountId, connectionId, ownerId: conn?.external_user_id ?? null, ig, conns, jobId: job!.id, medias }
}

const questionsOf = (companyId: string) =>
  adminSql`select * from audience_question where company_id = ${companyId} order by mentions desc, text`
const commentsOf = (companyId: string) =>
  adminSql`select * from audience_comment where company_id = ${companyId} order by commented_at`

describe('collectComments', () => {
  it('caminho feliz: grava, agrupa com contagem nossa e fecha o job', async () => {
    const m1 = media()
    const m2 = media()
    const old = media({ timestamp: new Date(FIXED_NOW.getTime() - 31 * DAY) })
    const s = await setup({
      medias: [m1, m2, old],
      comments: {
        [m1.id]: [
          comment('Como conecta no WhatsApp?', { likeCount: 5 }),
          comment('Ensina ligar no WhatsApp por favor', { likeCount: 2 }),
        ],
        [m2.id]: [comment('Isso não funciona no plano grátis né', { likeCount: 4 }), comment('Também quero WhatsApp nisso', { likeCount: 1 })],
        [old.id]: [comment('Muito antigo esse comentário aqui')],
      },
    })
    const prompts: string[] = []
    const deps = fakeDeps({ connections: s.conns.deps, ai: groupingAI(prompts) })
    await collectComments(deps, { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })

    expect(callsTo(s.ig, 'listComments').map((c) => c.args[0])).toEqual([m1.id, m2.id])
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('c1 ')
    const qs = await questionsOf(s.u.companyId)
    expect(qs).toHaveLength(2)
    const wa = qs.find((q) => q.kind === 'question')!
    expect(wa.mentions).toBe(3)
    expect(wa.likes).toBe(8)
    expect(wa.examples).toHaveLength(3)
    expect(wa.examples[0].like_count).toBe(5)
    expect(wa.examples[0].excerpt).toBe('Como conecta no WhatsApp?')
    const objection = qs.find((q) => q.kind === 'objection')!
    expect(objection.mentions).toBe(1)
    const cs = await commentsOf(s.u.companyId)
    expect(cs).toHaveLength(4)
    expect(cs.every((c) => c.clustered_at !== null)).toBe(true)
    const job = await getJob(s.jobId)
    expect(job.status).toBe('succeeded')
    expect(job.progress).toBe(2)
    expect(job.total).toBe(2)
  })

  it('cancelado durante a última mídia: não agrupa nem fecha (I)', async () => {
    const m1 = media()
    let s!: Awaited<ReturnType<typeof setup>>
    s = await setup({
      medias: [m1],
      comments: async () => {
        await cancelJob(testSql(), { jobId: s.jobId, canceledBy: s.u.userId })
        return [comment('Como conecta no WhatsApp?')]
      },
    })
    const prompts: string[] = []
    const deps = fakeDeps({ connections: s.conns.deps, ai: groupingAI(prompts) })
    await collectComments(deps, { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    expect(prompts).toEqual([])
    expect(await questionsOf(s.u.companyId)).toHaveLength(0)
    expect((await getJob(s.jobId)).status).toBe('canceled')
  })

  it('segunda rodada: incremental pelo comments_count e não duplica', async () => {
    const m1 = media({ commentsCount: 1 })
    const c1 = comment('Como conecta no WhatsApp?', { likeCount: 1 })
    const s = await setup({ medias: [m1], comments: { [m1.id]: [c1] } })
    const deps = fakeDeps({ connections: s.conns.deps, ai: groupingAI() })
    await collectComments(deps, { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    const [j2] = await adminSql`insert into job (company_id, kind, account_id, origin) values (${s.u.companyId}, 'collect_comments', ${s.accountId}, 'automation') returning id`
    await collectComments(deps, { jobId: j2!.id, companyId: s.u.companyId, accountId: s.accountId })
    expect(callsTo(s.ig, 'listComments')).toHaveLength(1)

    // Contagem nova: lê de novo, atualiza curtidas, não duplica.
    m1.commentsCount = 2
    const c2 = comment('Quero saber do WhatsApp também', { likeCount: 3 })
    ;(s.ig as unknown as { listComments: unknown }).listComments = async () => [{ ...c1, likeCount: 10 }, c2]
    const [j3] = await adminSql`insert into job (company_id, kind, account_id, origin) values (${s.u.companyId}, 'collect_comments', ${s.accountId}, 'automation') returning id`
    await collectComments(deps, { jobId: j3!.id, companyId: s.u.companyId, accountId: s.accountId })
    const cs = await commentsOf(s.u.companyId)
    expect(cs).toHaveLength(2)
    expect(cs.find((c) => c.external_id === c1.id)!.like_count).toBe(10)
    const qs = await questionsOf(s.u.companyId)
    expect(qs).toHaveLength(1)
    expect(qs[0]!.mentions).toBe(2)
  })

  it('filtra dono, oculto, link, só emoji e a palavra-gatilho do CTA', async () => {
    const m1 = media()
    const s = await setup({ medias: [m1] })
    await adminSql`
      insert into business_profile (company_id, cta_kind, cta_detail) values (${s.u.companyId}, 'dm_keyword', 'PAID')
      on conflict (company_id) do update set cta_kind = 'dm_keyword', cta_detail = 'PAID'`
    ;(s.ig as unknown as { listComments: unknown }).listComments = async () => [
      comment('Vou gravar um vídeo sobre WhatsApp', { fromId: s.ownerId }),
      comment('Escondido sobre o WhatsApp aqui', { hidden: true }),
      comment('olha https://x.com/whatsapp agora'),
      comment('🔥🔥🔥'),
      comment('Paid'),
      comment('Como conecta no WhatsApp?'),
    ]
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    const cs = await commentsOf(s.u.companyId)
    expect(cs.map((c) => c.text)).toEqual(['Como conecta no WhatsApp?'])
  })

  it('mídia sem post é ligada quando o post aparece', async () => {
    const m1 = media()
    const s = await setup({ medias: [m1], comments: { [m1.id]: [comment('Como conecta no WhatsApp?')] } })
    const deps = fakeDeps({ connections: s.conns.deps, ai: groupingAI() })
    await collectComments(deps, { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    expect((await commentsOf(s.u.companyId))[0]!.post_id).toBeNull()
    const [p] = await adminSql<{ id: string }[]>`
      insert into post (company_id, account_id, platform, external_id, format)
      values (${s.u.companyId}, ${s.accountId}, 'instagram', ${m1.shortcode}, 'reel') returning id`
    const [j2] = await adminSql`insert into job (company_id, kind, account_id, origin) values (${s.u.companyId}, 'collect_comments', ${s.accountId}, 'automation') returning id`
    await collectComments(deps, { jobId: j2!.id, companyId: s.u.companyId, accountId: s.accountId })
    expect((await commentsOf(s.u.companyId))[0]!.post_id).toBe(p!.id)
  })

  it('sem conexão → not_connected, sem chamar a Graph', async () => {
    const s = await setup({ connect: false })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    const job = await getJob(s.jobId)
    expect(job.status).toBe('failed')
    expect(job.error).toBe('not_connected')
    expect(s.ig.calls).toHaveLength(0)
  })

  it('token recusado → conexão marcada e connection_invalid, sem throw', async () => {
    const s = await setup()
    ;(s.ig as unknown as { listRecentMedia: unknown }).listRecentMedia = async () => {
      throw new OfficialApiError({ platform: 'instagram', status: 400, kind: 'auth', code: '190', subcode: '463' })
    }
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    const job = await getJob(s.jobId)
    expect(job.error).toBe('connection_invalid')
    const [c] = await adminSql`select status from platform_connection where id = ${s.connectionId}`
    expect(c!.status).toBe('expired')
  })

  it('permissão retirada → missing_scope', async () => {
    const s = await setup()
    ;(s.ig as unknown as { listRecentMedia: unknown }).listRecentMedia = async () => {
      throw new OfficialApiError({ platform: 'instagram', status: 403, kind: 'permission', code: '10' })
    }
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    expect((await getJob(s.jobId)).error).toBe('missing_scope')
  })

  it('mídia com erro na Graph é pulada; transitório relança', async () => {
    const m1 = media()
    const m2 = media()
    const s = await setup({
      medias: [m1, m2],
      comments: async (id) => {
        if (id === m1.id) throw new OfficialApiError({ platform: 'instagram', status: 404, kind: 'not_found' })
        return [comment('Como conecta no WhatsApp?')]
      },
    })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    expect((await getJob(s.jobId)).status).toBe('succeeded')
    expect(await commentsOf(s.u.companyId)).toHaveLength(1)

    const t = await setup({
      comments: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 500, kind: 'transient' })
      },
    })
    await expect(
      collectComments(fakeDeps({ connections: t.conns.deps, ai: groupingAI() }), {
        jobId: t.jobId,
        companyId: t.u.companyId,
        accountId: t.accountId,
      }),
    ).rejects.toThrow(OfficialApiError)
    expect((await getJob(t.jobId)).status).toBe('running')
  })

  it('uma mídia sem permissão é pulada; todas sem permissão → missing_scope (revisão final)', async () => {
    const m1 = media()
    const m2 = media()
    const s = await setup({
      medias: [m1, m2],
      comments: async (id) => {
        if (id === m1.id) throw new OfficialApiError({ platform: 'instagram', status: 403, kind: 'permission', code: '10' })
        return [comment('Como conecta no WhatsApp?')]
      },
    })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    expect((await getJob(s.jobId)).status).toBe('succeeded')
    expect(await questionsOf(s.u.companyId)).toHaveLength(1)

    const t = await setup({
      comments: async () => {
        throw new OfficialApiError({ platform: 'instagram', status: 403, kind: 'permission', code: '10' })
      },
    })
    await collectComments(fakeDeps({ connections: t.conns.deps, ai: groupingAI() }), { jobId: t.jobId, companyId: t.u.companyId, accountId: t.accountId })
    expect((await getJob(t.jobId)).error).toBe('missing_scope')
  })

  it('trecho do público sai sem @ de quem foi marcado (revisão final)', async () => {
    const m1 = media()
    const s = await setup({ medias: [m1], comments: { [m1.id]: [comment('@maria.silva olha isso, como faz no WhatsApp? @joao_1')] } })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    const [q] = await questionsOf(s.u.companyId)
    expect(q!.examples[0].excerpt).toBe('olha isso, como faz no WhatsApp?')
  })

  it('Gemini falha: relança, comentários ficam para o retry, que agrupa sem duplicar', async () => {
    const m1 = media()
    const s = await setup({ medias: [m1], comments: { [m1.id]: [comment('Como conecta no WhatsApp?')] } })
    const broken = fakeAI({ structured: (async () => { throw new Error('gemini 503') }) as never })
    await expect(
      collectComments(fakeDeps({ connections: s.conns.deps, ai: broken }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId }),
    ).rejects.toThrow('gemini 503')
    expect((await commentsOf(s.u.companyId))[0]!.clustered_at).toBeNull()
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    expect(await questionsOf(s.u.companyId)).toHaveLength(1)
    expect((await getJob(s.jobId)).status).toBe('succeeded')
  })
})

describe('clusterComments: validação e perguntas existentes', () => {
  it('refs inválidos saem, comentário fica no primeiro grupo, existing inválido vira novo, texto cortado', async () => {
    const m1 = media()
    const s = await setup({
      medias: [m1],
      comments: { [m1.id]: [comment('Primeira dúvida sobre isso aqui'), comment('Segunda dúvida sobre isso aqui')] },
    })
    const ai = fakeAI({
      structured: (async () => ({
        questions: [
          { existing: null, text: 'x'.repeat(400), kind: 'question', comment_refs: ['c1', 'c99'] },
          { existing: 'q99', text: 'Pedido novo', kind: 'request', comment_refs: ['c1', 'c2'] },
          { existing: null, text: 'Sem ref', kind: 'question', comment_refs: ['c50'] },
        ],
        ignored_refs: [],
      })) as never,
    })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    const qs = await adminSql`select text, kind, mentions from audience_question where company_id = ${s.u.companyId} order by kind`
    expect(qs).toHaveLength(2)
    expect(qs[0]).toMatchObject({ kind: 'question', mentions: 1 })
    expect(qs[0]!.text).toHaveLength(300)
    expect(qs[1]).toMatchObject({ kind: 'request', text: 'Pedido novo', mentions: 1 })
  })

  it('pergunta existente soma e mantém texto e tipo; descartada continua descartada', async () => {
    const m1 = media()
    const s = await setup({ medias: [m1], comments: { [m1.id]: [comment('Como faz pelo WhatsApp?', { likeCount: 4 })] } })
    await adminSql`
      insert into audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, status)
      values (${s.u.companyId}, 'instagram', 'Como conectar o Claude no WhatsApp?', 'request', 5, 10, now() - interval '3 days',
        now() - interval '3 days', 'dismissed')`
    await collectComments(fakeDeps({ connections: s.conns.deps, ai: groupingAI() }), {
      jobId: s.jobId,
      companyId: s.u.companyId,
      accountId: s.accountId,
    })
    const qs = await questionsOf(s.u.companyId)
    expect(qs).toHaveLength(1)
    expect(qs[0]).toMatchObject({ text: 'Como conectar o Claude no WhatsApp?', kind: 'request', mentions: 6, likes: 14, status: 'dismissed' })
  })

  it('lotes de 300, mais recentes primeiro', async () => {
    const m1 = media()
    const many = Array.from({ length: 301 }, (_, i) => comment(`Dúvida número ${i} sobre o assunto`))
    const s = await setup({ medias: [m1], comments: { [m1.id]: many } })
    const sizes: number[] = []
    const ai = fakeAI({
      structured: (async ({ text }: { text: string }) => {
        sizes.push(refsOf(text).size)
        return { questions: [], ignored_refs: [] }
      }) as never,
    })
    await collectComments(fakeDeps({ connections: s.conns.deps, ai }), { jobId: s.jobId, companyId: s.u.companyId, accountId: s.accountId })
    expect(sizes).toEqual([300, 1])
    const cs = await commentsOf(s.u.companyId)
    expect(cs.every((c) => c.clustered_at !== null)).toBe(true)
  })
})

describe('enqueueCollectComments', () => {
  it('clique duplo vira o mesmo job', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const sent: unknown[] = []
    const deps = { sql: testSql(), enqueue: async (_q: unknown, d: unknown) => void sent.push(d) }
    const origin = { origin: 'web' as const, originDetail: null, createdBy: u.userId }
    const [a, b] = await Promise.all([
      enqueueCollectComments(deps, { companyId: u.companyId, accountId, ...origin }),
      enqueueCollectComments(deps, { companyId: u.companyId, accountId, ...origin }),
    ])
    expect(a.jobId).toBe(b.jobId)
    expect([a.existing, b.existing].sort()).toEqual([false, true])
    expect(sent).toHaveLength(1)
  })
})
