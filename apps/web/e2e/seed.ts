// Seed privilegiado do E2E e do `pnpm seed:dev`: usuários reais pelo Supabase Auth e dados de
// domínio gravados direto no banco (conexão superuser de `@repo/db/testing`). Sem Apify nem Gemini.
import { randomBytes } from 'node:crypto'
import type { TxSql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { deckHash, mergeDesign } from '@repo/render/hash'
import { metrics, ownSpecs, postedHoursOffset, rivalSpecs, seedFixture, type PostSpec, type SeedFixture } from './fixture'
import { assertLocalDatabase, assertLocalSupabase } from './local-db'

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
  opts: { platform?: 'instagram' | 'linkedin'; creatorId?: string } = {},
): Promise<string> {
  let creatorId: string | null = opts.creatorId ?? null
  if (kind !== 'reference' && !creatorId) {
    const [c] = await tx<{ id: string }[]>`
      insert into public.creator (company_id, kind, display_name, origin, created_by)
      values (${companyId}, ${kind}, ${displayName}, 'web', ${userId}) returning id`
    creatorId = c!.id
  }
  const [row] = await tx<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, platform, handle, display_name, status, last_synced_at, origin, created_by)
    values (${companyId}, ${creatorId}, ${kind}, ${opts.platform ?? 'instagram'}, ${handle}, ${displayName}, 'active', now(), 'web', ${userId})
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
    const postedAt = at(s.daysAgo, postedHoursOffset(i))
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

const SP_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Dia civil em São Paulo (`YYYY-MM-DD`), `daysAgo` dias antes de agora. */
const saoPauloDay = (daysAgo: number) => SP_DAY.format(new Date(Date.now() - daysAgo * DAY))

/**
 * Pesquisa do dia: uma run de ontem e uma de hoje (datas de São Paulo), cada uma com 3 ideias e os
 * itens que as sustentam. Devolve os ids das ideias de hoje, na ordem do ranking.
 */
async function insertResearch(tx: Tx, f: SeedFixture, u: SeedUser): Promise<string[]> {
  const c = u.companyId
  let todayIdeas: string[] = []
  for (const [daysAgo, titles] of [[1, f.research.yesterday], [0, f.research.today]] as const) {
    const date = saoPauloDay(daysAgo)
    const [run] = await tx<{ id: string }[]>`
      insert into public.research_run (
        company_id, run_date, plan, source_stats, evaluated_count, skipped_repeats, model, origin, origin_detail, created_by,
        created_at
      ) values (
        ${c}, ${date}, ${tx.json({ subreddits: ['marketing'], x_queries: ['ia criadores'], web_queries: ['ia vídeo'] })},
        ${tx.json({ x: { count: 40 }, reddit: { count: 25 }, github: { count: 30 }, web: { count: 10 } })},
        105, ${daysAgo === 0 ? 2 : 0}, 'seed-model', 'automation', 'seed', ${u.id},
        ${new Date(Date.now() - daysAgo * DAY).toISOString()}
      ) returning id`
    const ids: string[] = []
    for (const [rank, title] of titles.entries()) {
      const [xItem] = await tx<{ id: string }[]>`
        insert into public.research_item (company_id, run_id, source, url, author, metrics)
        values (${c}, ${run!.id}, 'x', ${`https://x.com/seed${daysAgo}${rank}/status/${rank + 1}`}, ${`seed${daysAgo}${rank}`}, ${tx.json({ likes: 1200 - rank * 100 })})
        returning id`
      const [ghItem] = await tx<{ id: string }[]>`
        insert into public.research_item (company_id, run_id, source, url, title, metrics)
        values (${c}, ${run!.id}, 'github', ${`https://github.com/seed/repo-${daysAgo}-${rank}`}, ${`seed/repo-${daysAgo}-${rank}`}, ${tx.json({ stars_today: 300 - rank * 40, stars: 5000 })})
        returning id`
      const [idea] = await tx<{ id: string }[]>`
        insert into public.research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
        values (
          ${c}, ${run!.id}, ${rank + 1}, ${title}, ${[1, 6]}, ${rank === 0 ? 'make' : 'maybe'},
          ${`Demo visual forte (${title}).`}, ${'Mostrar o antes e depois em 30 segundos.'}, ${[xItem!.id, ghItem!.id]}
        ) returning id`
      ids.push(idea!.id)
    }
    if (daysAgo === 0) todayIdeas = ids
  }
  return todayIdeas
}

async function insertCreatorData(tx: Tx, f: SeedFixture, u: SeedUser) {
  const c = u.companyId
  await tx`
    insert into public.business_profile (
      company_id, what_you_do, market, offers, cta_kind, cta_detail, publish_platforms, audience,
      pains, desires, pillars, tones, goals, always_do, never_do, stage, weekly_videos,
      current_situation, story, updated_by
    ) values (
      ${c}, 'Estúdio de design que ajuda marcas pequenas a terem identidade visual própria.', 'b2b',
      ${['Identidade visual', 'Mentoria de marca']}, 'dm_keyword', 'MARCA',
      ${['Instagram', 'LinkedIn']}, 'Donos de pequenos negócios que querem uma marca profissional.',
      ${['Marca genérica', 'Não sabe por onde começar']}, ${['Ser reconhecido', 'Cobrar mais caro']},
      ${['Branding', 'Bastidores', 'Casos de clientes']}, ${['Didático', 'Direto']},
      ${['Leads', 'Autoridade']}, ${['Mostrar antes e depois']}, ${['Falar de preço no vídeo']},
      'growing', '2-3', 'Publica pouco e sem constância.', 'Começou como freelancer e abriu o estúdio em 2022.',
      ${u.id}
    )`
  const ownId = await insertAccount(tx, c, u.id, 'own', f.own, 'Estúdio Lumen')
  // Perfil como o sync_profile grava; a foto não existe no Storage local, então o web cai nas iniciais.
  await tx`
    update public.account
    set bio = ${f.ownProfile.bio}, external_url = ${f.ownProfile.externalUrl}, is_verified = true,
        category = ${f.ownProfile.category}, avatar_path = ${`${c}/${ownId}/seed.jpg`}
    where id = ${ownId}`
  await insertFollowers(tx, c, ownId, 12_000, 48)
  const ownPosts = await insertPosts(tx, c, ownId, f.own, ownSpecs(), { failedIndex: 7 })
  // A mesma pessoa no LinkedIn (conta própria da outra rede, mesmo creator): só perfil e seguidores.
  const [ownCreator] = await tx<{ creator_id: string }[]>`select creator_id from public.account where id = ${ownId}`
  const linkedinId = await insertAccount(tx, c, u.id, 'own', f.ownLinkedin, 'Estúdio Lumen', {
    platform: 'linkedin',
    creatorId: ownCreator!.creator_id,
  })
  // `now()` é o mesmo na transação toda: a conta do Instagram precisa vir primeiro nas telas que pegam a primeira própria.
  await tx`update public.account set created_at = created_at + interval '1 minute' where id = ${linkedinId}`
  await insertFollowers(tx, c, linkedinId, 2_400, 12)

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

  const researchIdeaIds = await insertResearch(tx, f, u)

  const reel = (hook: string) => ({
    spoken_hook: hook,
    on_screen_hook: hook,
    beats: ['Abrir com a dor', 'Mostrar o erro comum', 'Dar a solução em 3 passos'],
    cta: 'Comente "quero" que eu te mando o checklist',
    recording_notes: 'Gravar no estúdio, luz da janela',
  })
  const carousel = {
    slides: [
      { id: 's_seed0001', title: 'Cinco mitos', body: 'Que fazem você **perder** clientes' },
      { id: 's_seed0002', title: 'Mito 1', body: 'Postar todo dia é **obrigatório**' },
      { id: 's_seed0003', title: 'Mito 2', body: 'Quanto mais hashtag, **mais alcance**' },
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
      title: f.cards.fromResearch,
      source_type: 'research',
      source_research_idea_id: researchIdeaIds[0],
      content: { slides: [], cta: null },
      origin: 'web',
      origin_detail: null,
    },
    { status: 'script', format: 'reel', title: 'Antes e depois da reforma', source_type: 'own', source_post_id: ownPosts[20], content: reel('Olha a diferença'), origin: 'web', origin_detail: null },
    { status: 'ready', format: 'carousel', title: 'Cinco mitos sobre clareamento', source_type: 'free', content: carousel, origin: 'mcp', origin_detail: 'Claude' },
    {
      status: 'published',
      format: 'reel',
      title: f.cards.published,
      source_type: 'free',
      // #22 (16 dias): maduro e com base, o quadro mostra o multiplicador.
      published_post_id: ownPosts[22],
      content: reel('Um dia no estúdio'),
      origin: 'web',
      origin_detail: null,
    },
    { status: 'script', format: 'carousel', title: f.cards.rendered, source_type: 'free', content: carousel, origin: 'web', origin_detail: null },
    // Card parado: o quadro mostra "parado há 10 d".
    { status: 'script', format: 'reel', title: f.cards.stale, source_type: 'free', content: reel('Esquecido'), origin: 'web', origin_detail: null, updated_days_ago: 10 },
  ]
  const cardIds = new Map<string, string>()
  for (const [i, card] of cards.entries()) {
    const [row] = await tx<{ id: string }[]>`
      insert into public.pipeline_card (
        company_id, status, format, title, source_type, source_post_id, source_research_idea_id, content,
        published_post_id, position, origin, origin_detail, created_by, created_at, updated_at
      ) values (
        ${c}, ${card.status}, ${card.format}, ${card.title}, ${card.source_type},
        ${card.source_post_id ?? null}, ${card.source_research_idea_id ?? null}, ${tx.json(card.content)},
        ${card.published_post_id ?? null}, ${i + 1}, ${card.origin}, ${card.origin_detail}, ${u.id},
        now() - make_interval(days => ${card.updated_days_ago ?? 0}), now() - make_interval(days => ${card.updated_days_ago ?? 0})
      ) returning id`
    cardIds.set(card.title, row!.id)
  }
  await insertAudienceAndRender(tx, f, u, cardIds.get(f.cards.rendered)!, carousel)
}

/**
 * E — 4 perguntas do público (uma de cada tipo), o visual da marca (`carousel_look`) e
 * um render de exemplo no card `rendered` (3 slides; os objetos não existem no Storage:
 * a miniatura falha calada, o que basta para a tela).
 */
async function insertAudienceAndRender(
  tx: Tx,
  f: SeedFixture,
  u: SeedUser,
  cardId: string,
  carousel: { slides: { id: string; title: string; body: string }[]; cta: string | null },
) {
  const c = u.companyId
  const example = (excerpt: string, likes: number) => [{ comment_id: `seed-${likes}`, post_id: null, excerpt, like_count: likes }]
  const questions = [
    ['question', 'Como conectar o Claude no WhatsApp?', 12, example('como faz isso no zap?', 9)],
    ['request', 'Faz um vídeo mostrando o passo a passo', 7, example('grava o passo a passo pfv', 4)],
    ['objection', 'Isso não funciona no plano grátis', 4, example('no grátis não roda', 2)],
    ['praise', 'Conteúdo muito bom', 9, example('muito bom!!', 1)],
  ] as const
  for (const [kind, text, mentions, examples] of questions) {
    await tx`
      insert into public.audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, examples)
      values (${c}, 'instagram', ${text}, ${kind}, ${mentions}, ${mentions * 3}, now() - interval '5 days', now() - interval '1 day',
        ${tx.json(examples as never)})`
  }
  // Visual da marca: fundo creme e destaque roxo (o editor e o render partem dele).
  const look = { background: '#F6F1E7', accent: '#7C3AED' }
  await tx`insert into public.carousel_look (company_id, design, updated_by) values (${c}, ${tx.json(look)}, ${u.id})`
  // Render em dia com o visual efetivo (padrão ← marca): `template`/`style` são as colunas legadas (NOT NULL).
  const design = mergeDesign(look)
  const paths = carousel.slides.map((_, n) => `${c}/${cardId}/render-seed-0${n + 1}.jpg`)
  const [r] = await tx<{ id: string }[]>`
    insert into public.carousel_render (company_id, card_id, template, style, design, content_hash, slide_count, slide_paths, origin, created_by)
    values (${c}, ${cardId}, 'tweet', '{}'::jsonb, ${tx.json(design)}, ${deckHash({ design, slides: carousel.slides, cta: carousel.cta })},
      ${paths.length}, ${`{${paths.join(',')}}`}::text[], 'web', ${u.id})
    returning id`
  for (const [position, path] of paths.entries()) {
    await tx`
      insert into public.card_media (company_id, card_id, kind, path, mime, bytes, width, height, position, status, origin, created_by, render_id)
      values (${c}, ${cardId}, 'image', ${path}, 'image/jpeg', 300000, 1080, 1350, ${position}, 'ready', 'web', ${u.id}, ${r!.id})`
  }
  // O Claude criou o plano do carrossel há uma hora (a gaveta Atividade mostra).
  await tx`
    insert into public.card_activity (company_id, card_id, action, fields, origin, origin_detail, created_by, created_at)
    values (${c}, ${cardId}, 'outline_set', '{}', 'mcp', 'Claude', ${u.id}, now() - interval '1 hour')`
  void f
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
 * 2 rivais, 1 referência, a pesquisa de ontem e de hoje e cards em todas as colunas) e um superadmin com uma
 * segunda company.
 */
export async function seed(o: SeedOptions): Promise<SeedResult> {
  assertLocalDatabase(databaseUrl)
  assertLocalSupabase(o.supabaseUrl)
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
