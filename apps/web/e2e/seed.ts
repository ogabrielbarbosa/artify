// Seed privilegiado do E2E e do `pnpm seed:dev`: usuários reais pelo Supabase Auth e dados de
// domínio gravados direto no banco (conexão superuser de `@repo/db/testing`). Sem Apify nem Gemini.
import { randomBytes } from 'node:crypto'
import type { TxSql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { seedFixture, type SeedFixture } from './fixture'
import { assertLocalDatabase } from './local-db'

export { seedFixture, type SeedFixture }

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

export type SeedUser = { id: string; email: string; password: string; companyId: string }
export type SeedResult = { fixture: SeedFixture; creator: SeedUser; admin: SeedUser }

export type SeedOptions = {
  /** Prefixo dos e-mails (`<prefix>@teste.dev`, `<prefix>-admin@teste.dev`); o seed anterior com ele é apagado. */
  prefix: string
  supabaseUrl: string
  anonKey: string
  /** Apaga também outros usuários `<prefix>-…@teste.dev` (ex.: os cadastros feitos pelo E2E). */
  purgeAll?: boolean
}

/** Fecha a conexão do seed (o processo só termina depois disso). */
export const closeSeedConnection = () => adminSql.end()

export const generatePassword = () => randomBytes(12).toString('base64url')

/** Apaga os usuários do seed (e as companies de que são donos). */
export async function purgeSeed(prefix: string, all = false): Promise<void> {
  assertLocalDatabase(databaseUrl)
  const rows = all
    ? await adminSql<{ id: string }[]>`
        select id from auth.users where email = ${`${prefix}@teste.dev`} or email like ${`${prefix}-%@teste.dev`}`
    : await adminSql<{ id: string }[]>`
        select id from auth.users where email in ${adminSql([`${prefix}@teste.dev`, `${prefix}-admin@teste.dev`])}`
  await deleteTestUsers(rows.map((r) => r.id))
}

/** Cadastro pelo GoTrue (confirmação de e-mail desligada na stack local); o trigger cria profile e company. */
async function signUp(
  o: SeedOptions,
  user: { email: string; name: string; company: string },
  password: string,
): Promise<SeedUser> {
  const res = await fetch(`${o.supabaseUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: o.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password, data: { name: user.name, company_name: user.company } }),
  })
  const body = (await res.json()) as { user?: { id: string }; id?: string; msg?: string }
  const id = body.user?.id ?? body.id
  if (!res.ok || !id) throw new Error(`signup de ${user.email} falhou (${res.status}): ${JSON.stringify(body)}`)
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${id} and role = 'owner'`
  if (!row) throw new Error(`trigger de cadastro não criou company para ${user.email}`)
  return { id, email: user.email, password, companyId: row.company_id }
}

type PostSpec = {
  daysAgo: number
  format: 'reel' | 'carousel'
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
}

type Tx = TxSql

const at = (daysAgo: number, hours = 0) => new Date(Date.now() - daysAgo * DAY - hours * HOUR)

const TOPICS = [
  'Como atrair pacientes pelo Instagram',
  'Bastidores de um dia no estúdio',
  'Três mitos sobre clareamento',
  'Antes e depois de uma reforma de marca',
  'O que perguntar na primeira consulta',
  'Rotina de conteúdo em 30 minutos',
]
const HOOKS = ['Secret Reveal', 'Educational', 'Contrarian', 'Question', 'Comparison']
const VISUALS = ['Talking Head', 'Screen Recording', 'B-Roll', 'Mixed/Overlay', 'Text Only']
const STRUCTURES = ['Listicle', 'Step-by-Step', 'Story', 'Problem/Solution']

async function insertAccount(
  tx: Tx,
  companyId: string,
  userId: string,
  kind: 'own' | 'rival' | 'reference',
  handle: string,
  displayName: string,
): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    insert into public.account (company_id, kind, handle, display_name, status, last_synced_at, origin, created_by)
    values (${companyId}, ${kind}, ${handle}, ${displayName}, 'active', now(), 'web', ${userId})
    returning id`
  return row!.id
}

/** Seguidores diários dos últimos 10 dias, crescendo de `start` por `step` ao dia. */
async function insertFollowers(tx: Tx, companyId: string, accountId: string, start: number, step: number) {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    company_id: companyId,
    account_id: accountId,
    captured_at: at(9 - i, -1),
    followers: start + step * i,
    following: 310,
    post_count: 120 + i,
  }))
  await tx`insert into public.account_snapshot ${tx(rows)}`
}

/** Posts com análise `done` (exceto `failed`) e snapshots diários dos últimos 10 dias. */
async function insertPosts(
  tx: Tx,
  companyId: string,
  accountId: string,
  handle: string,
  specs: PostSpec[],
  opts: { failedIndex?: number } = {},
): Promise<string[]> {
  const ids: string[] = []
  for (const [i, s] of specs.entries()) {
    const failed = opts.failedIndex === i
    const postedAt = at(s.daysAgo, (i * 5) % 14)
    const [row] = await tx<{ id: string }[]>`
      insert into public.post (
        company_id, account_id, external_id, format, url, caption, posted_at, duration_seconds,
        views, likes, comments, shares, metrics_updated_at, analysis_status, analysis_error
      ) values (
        ${companyId}, ${accountId}, ${`${handle}-${i}`}, ${s.format},
        ${`https://www.instagram.com/p/${handle.replace(/\W/g, '')}${i}/`},
        ${`${TOPICS[i % TOPICS.length]} — post ${i + 1} de @${handle}. Salve para ver depois!`},
        ${postedAt}, ${s.format === 'reel' ? 20 + (i % 5) * 9 : null},
        ${s.views}, ${s.likes}, ${s.comments}, ${s.shares}, now(),
        ${failed ? 'failed' : 'done'}, ${failed ? 'no_media' : null}
      ) returning id`
    const postId = row!.id
    ids.push(postId)

    if (!failed) {
      const topic = TOPICS[i % TOPICS.length]!
      const slides =
        s.format === 'carousel'
          ? [
              { index: 1, text: topic, role: 'hook' },
              { index: 2, text: 'O contexto que quase ninguém conta.', role: 'context' },
              { index: 3, text: 'O passo a passo, em três etapas.', role: 'body' },
              { index: 4, text: 'Salve e mande para quem precisa.', role: 'cta' },
            ]
          : null
      await tx`
        insert into public.post_analysis (
          company_id, post_id, model, transcript, slides, spoken_hook, hook_framework, hook_structure,
          text_hook, visual_hook_graphic, visual_hook_movement, visual_hook_layout, visual_format,
          audio_hook_structure, audio_hook_specifics, topic, topic_summary, content_structure, cta
        ) values (
          ${companyId}, ${postId}, 'seed-model',
          ${s.format === 'reel' ? `Você sabia? ${topic}. Hoje eu te mostro como fazer isso em três passos.` : null},
          ${slides ? tx.json(slides) : null},
          ${s.format === 'reel' ? `Ninguém te conta isso sobre ${topic.toLowerCase()}` : null},
          'Curiosidade + promessa', ${HOOKS[i % HOOKS.length]!},
          ${topic}, 'Texto grande no topo', 'Corte rápido no primeiro segundo', 'Rosto centralizado',
          ${VISUALS[i % VISUALS.length]!}, 'Fala direta', 'Música baixa de fundo',
          ${topic}, ${`O post explica ${topic.toLowerCase()} com exemplos do dia a dia.`},
          ${STRUCTURES[i % STRUCTURES.length]!}, 'Siga para mais dicas'
        )`
    }

    const snapshots = Array.from({ length: 10 }, (_, k) => 9 - k)
      .map((d) => ({ d, capturedAt: at(d, -2) }))
      .filter(({ capturedAt }) => capturedAt > postedAt)
      .map(({ d, capturedAt }) => {
        const f = 1 - d * 0.04
        const scale = (v: number | null) => (v === null ? null : Math.round(v * f))
        return {
          company_id: companyId,
          post_id: postId,
          captured_at: capturedAt,
          views: scale(s.views),
          likes: scale(s.likes),
          comments: scale(s.comments),
          shares: scale(s.shares),
        }
      })
    if (snapshots.length > 0) await tx`insert into public.post_snapshot ${tx(snapshots)}`
  }
  return ids
}

/** Métricas "normais" em torno de `base`, com curtidas nulas a cada 5 posts (curtidas ocultas). */
function metrics(i: number, views: number | null, hideLikes: boolean): Omit<PostSpec, 'daysAgo' | 'format'> {
  return {
    views,
    likes: hideLikes || views === null ? null : Math.round(views * 0.06),
    comments: views === null ? null : Math.round(views * 0.004) + (i % 7),
    shares: i % 3 === 0 || views === null ? null : Math.round(views * 0.01),
  }
}

/**
 * Conta própria: 30 posts, um a cada 2 dias (60 → 2 dias atrás). Os 5 primeiros ficam "Sem base";
 * #20 (20 dias) é viral e #25 (10 dias) é hit, ambos com curtidas ocultas; #17 abaixo da média.
 */
function ownSpecs(): PostSpec[] {
  return Array.from({ length: 30 }, (_, i) => {
    let views: number | null = 8000 + ((i * 937) % 4000)
    if (i === 20) views = 65_000
    if (i === 25) views = 26_000
    if (i === 17) views = 3_000
    if (i === 3) views = null
    return { daysAgo: 60 - 2 * i, format: i % 2 === 0 ? 'reel' : 'carousel', ...metrics(i, views, i % 5 === 0) }
  })
}

/** Rival: 12 posts (40 → 7 dias atrás) com um viral e um hit nos últimos 30 dias. */
function rivalSpecs(base: number, viral: number, hit: number): PostSpec[] {
  return Array.from({ length: 12 }, (_, i) => {
    let views = base + ((i * 1733) % (base / 2))
    if (i === viral) views = base * 7
    if (i === hit) views = Math.round(base * 2.8)
    return { daysAgo: 40 - 3 * i, format: i % 3 === 0 ? 'carousel' : 'reel', ...metrics(i, views, i === 4) }
  })
}

async function insertCreatorData(tx: Tx, f: SeedFixture, u: SeedUser) {
  const c = u.companyId
  const ownId = await insertAccount(tx, c, u.id, 'own', f.own, 'Estúdio Lumen')
  await insertFollowers(tx, c, ownId, 12_000, 48)
  const ownPosts = await insertPosts(tx, c, ownId, f.own, ownSpecs(), { failedIndex: 7 })

  const rivalPosts: string[][] = []
  for (const [k, handle] of f.rivals.entries()) {
    const id = await insertAccount(tx, c, u.id, 'rival', handle, k === 0 ? 'Marca Aurora' : 'Studio Norte')
    await insertFollowers(tx, c, id, 40_000 + k * 15_000, 120 - k * 30)
    rivalPosts.push(await insertPosts(tx, c, id, handle, rivalSpecs(20_000 - k * 6_000, 9 - k, 7 - k)))
  }

  const refId = await insertAccount(tx, c, u.id, 'reference', f.reference, 'Ref Criativa')
  await insertPosts(tx, c, refId, f.reference, [
    { daysAgo: 12, format: 'reel', ...metrics(1, 150_000, false) },
    { daysAgo: 5, format: 'carousel', ...metrics(2, 48_000, true) },
  ])

  const redditIds: string[] = []
  for (const [k, name] of f.subreddits.entries()) {
    const [sub] = await tx<{ id: string }[]>`
      insert into public.subreddit (company_id, name, origin, created_by)
      values (${c}, ${name}, 'web', ${u.id}) returning id`
    const titles = [
      'Qual foi o post que mais trouxe clientes para vocês?',
      'Reels curtos ainda funcionam em 2026?',
      'Como vocês organizam a pauta da semana?',
      'Carrossel ou Reel para explicar um serviço?',
      'Dica: responda os comentários na primeira hora',
    ]
    const rows = titles.map((title, i) => ({
      company_id: c,
      subreddit_id: sub!.id,
      external_id: `t3_${name}${i}`,
      title: k === 0 ? title : `[${name}] ${title}`,
      body: 'Queria ouvir a experiência de quem já testou. O que deu certo e o que não deu?',
      score: i === 4 ? null : 1500 - i * 230 - k * 100,
      num_comments: 40 + i * 12,
      url: `https://www.reddit.com/r/${name}/comments/${name}${i}/`,
      posted_at: at(0, 2 + i * 3),
    }))
    const inserted = await tx<{ id: string }[]>`insert into public.reddit_post ${tx(rows)} returning id`
    redditIds.push(...inserted.map((r) => r.id))
  }

  const reel = (hook: string) => ({
    spoken_hook: hook,
    on_screen_hook: hook,
    beats: ['Abrir com a dor', 'Mostrar o erro comum', 'Dar a solução em 3 passos'],
    cta: 'Comente "quero" que eu te mando o checklist',
    recording_notes: 'Gravar no estúdio, luz da janela',
  })
  const carousel = {
    slides: [
      { title: 'Cinco mitos', body: 'Que fazem você perder clientes' },
      { title: 'Mito 1', body: 'Postar todo dia é obrigatório' },
    ],
    cta: 'Salve para consultar depois',
  }
  const cards = [
    { status: 'idea', format: 'reel', title: f.cards.dragMe, source_type: 'free', content: reel('Três erros na primeira consulta'), origin: 'web', origin_detail: null },
    {
      status: 'idea',
      format: 'reel',
      title: 'Gancho do viral da Aurora',
      source_type: 'rival',
      source_post_id: rivalPosts[0]![9],
      content: reel('O que a Aurora fez certo'),
      origin: 'mcp',
      origin_detail: 'ChatGPT',
    },
    {
      status: 'idea',
      format: 'carousel',
      title: 'Responder dúvidas do Reddit',
      source_type: 'reddit',
      source_reddit_post_id: redditIds[0],
      content: { slides: [], cta: null },
      origin: 'web',
      origin_detail: null,
    },
    { status: 'script', format: 'reel', title: 'Antes e depois da reforma', source_type: 'own', source_post_id: ownPosts[20], content: reel('Olha a diferença'), origin: 'web', origin_detail: null },
    { status: 'ready', format: 'carousel', title: 'Cinco mitos sobre clareamento', source_type: 'free', content: carousel, origin: 'mcp', origin_detail: 'Claude' },
    {
      status: 'published',
      format: 'reel',
      title: 'Bastidores do estúdio',
      source_type: 'free',
      published_post_id: ownPosts[29],
      content: reel('Um dia no estúdio'),
      origin: 'web',
      origin_detail: null,
    },
  ]
  for (const [i, card] of cards.entries()) {
    await tx`
      insert into public.pipeline_card (
        company_id, status, format, title, source_type, source_post_id, source_reddit_post_id, content,
        published_post_id, position, origin, origin_detail, created_by
      ) values (
        ${c}, ${card.status}, ${card.format}, ${card.title}, ${card.source_type},
        ${card.source_post_id ?? null}, ${card.source_reddit_post_id ?? null}, ${tx.json(card.content)},
        ${card.published_post_id ?? null}, ${i + 1}, ${card.origin}, ${card.origin_detail}, ${u.id}
      )`
  }
}

/** Segunda company (a do superadmin): conta própria com poucos posts e um card. */
async function insertOtherCompanyData(tx: Tx, f: SeedFixture, u: SeedUser) {
  const c = u.companyId
  const ownId = await insertAccount(tx, c, u.id, 'own', f.otherOwn, 'Outra Marca')
  await insertFollowers(tx, c, ownId, 3_000, 10)
  await insertPosts(
    tx,
    c,
    ownId,
    f.otherOwn,
    Array.from({ length: 6 }, (_, i) => ({ daysAgo: 20 - 3 * i, format: 'reel' as const, ...metrics(i, 900 + i * 50, false) })),
  )
  await tx`
    insert into public.pipeline_card (company_id, status, format, title, source_type, content, position, origin, created_by)
    values (${c}, 'idea', 'reel', ${f.cards.otherCompany}, 'free', ${tx.json({})}, 1, 'web', ${u.id})`
}

/**
 * Apaga o seed anterior do mesmo prefixo e cria: criador (company com conta própria de 30 posts,
 * 2 rivais, 1 referência, 2 subreddits e cards em todas as colunas) e um superadmin com uma
 * segunda company.
 */
export async function seed(o: SeedOptions): Promise<SeedResult> {
  assertLocalDatabase(databaseUrl)
  const fixture = seedFixture(o.prefix)
  await purgeSeed(o.prefix, o.purgeAll)
  const creator = await signUp(o, fixture.creator, generatePassword())
  const admin = await signUp(o, fixture.admin, generatePassword())
  await makePlatformAdmin(admin.id)
  await adminSql.begin(async (tx) => {
    await insertCreatorData(tx, fixture, creator)
    await insertOtherCompanyData(tx, fixture, admin)
  })
  return { fixture, creator, admin }
}
