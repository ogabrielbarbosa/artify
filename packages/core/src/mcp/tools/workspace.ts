import { and, desc, eq, inArray, sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import { schema, withUser } from '@repo/db'
import { ActionError, type ActionDeps } from '../../actions/deps.js'
import type { RequestContext } from '../../context.js'
import { clientLabel, type ToolContext, type ToolDef } from '../define.js'
import { resolveToolCompany, type CompanyOption } from '../company.js'
import { PROMPTS } from '../prompts.js'
import { WORKSPACE_URI } from '../resources.js'
import { fmtNumber, platformArg, toSaoPauloIso } from '../format.js'
import { businessProfileSummary, hasAnyBusinessField, isBusinessProfileFilled } from '../../business-profile.js'
import { readBusinessProfile } from '../../actions/business-profile.js'

const accountStatus = z.enum(['active', 'not_found', 'paused'])
const accountRef = z.object({ id: z.string(), platform: platformArg, handle: z.string(), status: accountStatus })

const Experience = z.object({
  position: z.string().nullable(),
  company_name: z.string().nullable(),
  duration: z.string().nullable(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  description: z.string().nullable(),
})

const Profile = z.object({
  id: z.string(),
  platform: platformArg,
  handle: z.string(),
  display_name: z.string().nullable(),
  bio: z.string().nullable(),
  category: z.string().nullable().describe('No LinkedIn, o headline do perfil.'),
  followers: z.number().int().nullable(),
  followers_null_reason: z.literal('not_provided').nullable(),
  status: accountStatus,
  last_synced_at: z.string().nullable(),
  experience: z.array(Experience).optional().describe('Só no LinkedIn: experiências do perfil, da mais recente à mais antiga.'),
  source: z
    .enum(['official', 'apify'])
    .describe(
      'De onde vêm os posts e números: `official` = Instagram conectado pela API oficial (alcance, salvamentos, comentários); `apify` = coleta pública pelo @ (modo limitado; no LinkedIn é sempre assim).',
    ),
})

const Person = z.object({ creator_id: z.string(), display_name: z.string() })

// A — ciclo de aprendizado: card parado há mais de 7 dias numa coluna aberta.
export const STALE_CARD_DAYS = 7
export const STALE_ITEMS_MAX = 5
const OpenStatus = z.enum(['idea', 'script', 'ready'])
const OPEN_STATUS_PT = { idea: 'ideia', script: 'roteiro', ready: 'pronto' } as const

export const WorkspaceOutput = z.object({
  company: z.object({ id: z.string(), name: z.string(), niche: z.string().nullable() }),
  platforms: z.array(platformArg).describe('Redes com pelo menos uma conta cadastrada.'),
  me: Person.extend({ profiles: z.array(Profile) })
    .nullable()
    .describe('Você: a pessoa própria e o perfil de cada rede (no LinkedIn, com as experiências). Nulo sem conta própria.'),
  rivals: z.array(Person.extend({ accounts: z.array(accountRef) })).describe('Perfis de inspiração acompanhados, agrupados por pessoa.'),
  references: z.array(accountRef).describe('Perfis de inspiração só com posts analisados pelo link (sem coleta nem medição diária).'),
  jobs_in_progress: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      status: z.enum(['queued', 'running']),
      progress: z.number().int(),
      total: z.number().int().nullable(),
      account_handle: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  pipeline: z.object({
    idea: z.number().int(),
    script: z.number().int(),
    ready: z.number().int(),
    published: z.number().int(),
  }),
  business_profile: z
    .object({
      filled: z.boolean().describe('O essencial está preenchido (o que a pessoa faz e o público).'),
      summary: z.string().nullable().describe('Resumo de um parágrafo (o que faz, público, tom e CTA); nulo se nada foi preenchido.'),
      voice_guide: z
        .enum(['auto', 'manual'])
        .nullable()
        .describe('Guia de voz: `auto` (gerado dos posts), `manual` (editado pela pessoa) ou nulo (ainda não gerado).'),
    })
    .describe('Perfil de negócio: leia inteiro com `get_business_profile` antes de criar ideias ou roteiros.'),
  canvas_enabled: z
    .boolean()
    .describe('A pessoa usa o Canva (app de desktop artify): carrossel novo nasce lá (`get_canvas_kit` → `create_canvas` → `set_canvas_page`).'),
  content_briefs: z
    .array(
      z.object({
        platform: platformArg,
        created_at: z.string(),
        automatic: z.boolean().describe('Brief semanal gerado pelo artify (`true`) ou guardado numa conversa (`false`).'),
      }),
    )
    .describe('Redes com brief de desempenho guardado (o mais recente de cada): leia com `get_content_brief` antes de ideias e roteiros.'),
  stale_cards: z
    .object({
      count: z.number().int(),
      threshold_days: z.number().int(),
      items: z.array(
        z.object({ id: z.string(), title: z.string(), status: OpenStatus, platform: platformArg, days_stale: z.number().int() }),
      ),
    })
    .describe(
      'Cards em ideia/roteiro/pronto sem edição há mais de 7 dias (os planejados para o futuro não contam); até 5, do mais antigo ao mais novo. Pergunte antes de mexer.',
    ),
  week_quota: z
    .object({
      week_start: z.string().describe('Segunda, YYYY-MM-DD (São Paulo).'),
      week_end: z.string().describe('Domingo, YYYY-MM-DD.'),
      target: z.number().int().nullable().describe('Meta da semana (piso de weekly_videos); nulo se não informado.'),
      planned: z.number().int().describe('Cards com planned_for nesta semana, ainda não publicados.'),
      published: z.number().int().describe('Cards publicados nesta semana.'),
      remaining: z.number().int().nullable().describe('max(target − planned − published, 0); nulo sem meta.'),
    })
    .describe('Cota da semana (seg–dom, São Paulo): use no `planejar_semana` para preencher só o que falta.'),
  knowledge: z
    .object({ ready: z.number().int(), processing: z.number().int() })
    .describe('Base de conhecimento (artigos, PDFs e páginas): com `ready` > 0, use `search_knowledge` ao criar.'),
  playbooks: z
    .array(z.object({ name: z.string(), title: z.string(), when_to_use: z.string() }))
    .describe('Playbooks disponíveis: chame `get_playbook` com o nome certo antes de gerar ideias, roteiros ou análises.'),
  // D — conexão oficial e publicação
  connections: z
    .array(
      z.object({
        platform: platformArg,
        status: z.string().describe('`active`, `expired`, `revoked` ou `error`.'),
        username: z.string().nullable(),
        can_publish: z.boolean().describe('Pode agendar e publicar por `schedule_publication`/`publish_now`.'),
        expires_at: z.string().nullable(),
        expiring_soon: z.boolean().describe('Vence em menos de 7 dias: peça para reconectar em Conexões → Minhas redes.'),
      }),
    )
    .describe('Redes conectadas pela API oficial (publicação). Sem a rede aqui, peça para conectar em Conexões → Minhas redes no app.'),
})
export type Workspace = z.infer<typeof WorkspaceOutput>

/** Experiências do `platform_data` do perfil do LinkedIn (chaves camelCase da coleta) em snake_case. */
function readExperience(platformData: unknown): z.infer<typeof Experience>[] {
  const raw = (platformData as { experience?: unknown } | null)?.experience
  if (!Array.isArray(raw)) return []
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return raw.map((e: Record<string, unknown>) => ({
    position: str(e.position),
    company_name: str(e.companyName),
    duration: str(e.duration),
    start_date: str(e.startDate),
    end_date: str(e.endDate),
    description: str(e.description),
  }))
}

/** Contexto da company do `ctx`: o que o modelo precisa saber no começo da conversa. */
export async function getWorkspace(deps: ActionDeps, ctx: RequestContext): Promise<Workspace> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const cid = ctx.companyId
    const [company] = await tx
      .select({ id: schema.company.id, name: schema.company.name, niche: schema.company.niche, canvasEnabled: schema.company.canvasEnabled })
      .from(schema.company)
      .where(eq(schema.company.id, cid))
    if (!company) throw new Error(`company ${cid} invisível para o usuário do contexto`)

    const accounts = await tx
      .select({
        id: schema.account.id,
        creatorId: schema.account.creatorId,
        kind: schema.account.kind,
        platform: schema.account.platform,
        handle: schema.account.handle,
        displayName: schema.account.displayName,
        bio: schema.account.bio,
        category: schema.account.category,
        platformData: schema.account.platformData,
        status: schema.account.status,
        lastSyncedAt: schema.account.lastSyncedAt,
      })
      .from(schema.account)
      .where(eq(schema.account.companyId, cid))
      .orderBy(schema.account.platform, schema.account.handle)

    const creators = await tx
      .select({ id: schema.creator.id, kind: schema.creator.kind, displayName: schema.creator.displayName })
      .from(schema.creator)
      .where(eq(schema.creator.companyId, cid))
      .orderBy(schema.creator.displayName)

    const ownAccounts = accounts.filter((a) => a.kind === 'own')
    const followersOf = new Map<string, number | null>()
    for (const own of ownAccounts) {
      const [snap] = await tx
        .select({ followers: schema.accountSnapshot.followers })
        .from(schema.accountSnapshot)
        .where(and(eq(schema.accountSnapshot.companyId, cid), eq(schema.accountSnapshot.accountId, own.id)))
        .orderBy(desc(schema.accountSnapshot.capturedAt))
        .limit(1)
      followersOf.set(own.id, snap?.followers ?? null)
    }

    const jobs = await tx
      .select({
        id: schema.job.id,
        kind: schema.job.kind,
        status: schema.job.status,
        progress: schema.job.progress,
        total: schema.job.total,
        accountHandle: schema.account.handle,
        createdAt: schema.job.createdAt,
      })
      .from(schema.job)
      .leftJoin(schema.account, eq(schema.account.id, schema.job.accountId))
      .where(and(eq(schema.job.companyId, cid), inArray(schema.job.status, ['queued', 'running'])))
      .orderBy(desc(schema.job.createdAt))

    const counts = await tx
      .select({ status: schema.pipelineCard.status, n: dsql<number>`count(*)::int` })
      .from(schema.pipelineCard)
      .where(eq(schema.pipelineCard.companyId, cid))
      .groupBy(schema.pipelineCard.status)
    const pipeline = { idea: 0, script: 0, ready: 0, published: 0 }
    for (const c of counts) pipeline[c.status] = c.n

    const bp = await readBusinessProfile(tx, cid)
    const business_profile = {
      filled: isBusinessProfileFilled(bp),
      summary: hasAnyBusinessField(bp)
        ? (businessProfileSummary(bp) ?? 'Perfil parcial: leia com `get_business_profile`.')
        : null,
      voice_guide: bp.voice_guide_source,
    }

    const [q] = await tx.execute<{ week_start: string; week_end: string; target: number | null; planned: number; published: number }>(
      dsql`select week_start::text, week_end::text, target, planned, published from public.week_quota(${cid}::uuid)`,
    )
    const [kc] = await tx.execute<{ ready: number; processing: number }>(dsql`
      select count(*) filter (where status = 'ready')::int as ready, count(*) filter (where status = 'processing')::int as processing
      from public.knowledge_item where company_id = ${cid}::uuid`)
    const knowledge = { ready: Number(kc?.ready ?? 0), processing: Number(kc?.processing ?? 0) }
    const week_quota = {
      week_start: q!.week_start,
      week_end: q!.week_end,
      target: q!.target,
      planned: q!.planned,
      published: q!.published,
      remaining: q!.target === null ? null : Math.max(q!.target - q!.planned - q!.published, 0),
    }

    const briefs = await tx
      .selectDistinctOn([schema.contentBrief.platform], {
        platform: schema.contentBrief.platform,
        createdAt: schema.contentBrief.createdAt,
        origin: schema.contentBrief.origin,
        originDetail: schema.contentBrief.originDetail,
      })
      .from(schema.contentBrief)
      .where(eq(schema.contentBrief.companyId, cid))
      .orderBy(schema.contentBrief.platform, desc(schema.contentBrief.createdAt))

    // Usa o índice parcial pipeline_card_open_updated_idx (company_id, updated_at).
    const staleWhere = dsql`c.company_id = ${cid}::uuid and c.status in ('idea', 'script', 'ready')
      and c.updated_at < now() - make_interval(days => ${STALE_CARD_DAYS})
      and (c.planned_for is null or c.planned_for < now())`
    const [staleCount] = await tx.execute<{ n: number }>(dsql`select count(*)::int as n from public.pipeline_card c where ${staleWhere}`)
    const staleItems = await tx.execute<{ id: string; title: string; status: z.infer<typeof OpenStatus>; platform: 'instagram' | 'linkedin'; days_stale: number }>(dsql`
      select c.id, c.title, c.status, c.platform,
        floor(extract(epoch from now() - c.updated_at) / 86400)::int as days_stale
      from public.pipeline_card c
      where ${staleWhere}
      order by c.updated_at asc, c.id
      limit ${STALE_ITEMS_MAX}`)
    // D: conexões oficiais (view sem segredo).
    const connectionRows = (await tx.execute(dsql`
      select platform, account_id, status, scopes, username, can_publish, expires_at, expiring_soon
      from public.platform_connection_public where company_id = ${cid} order by platform`)) as unknown as {
      platform: 'instagram' | 'linkedin'
      account_id: string
      status: string
      scopes: string[]
      username: string | null
      can_publish: boolean
      expires_at: string | Date | null
      expiring_soon: boolean
    }[]

    // F — a mesma regra do `ownSourceFor` dos jobs: Instagram, conexão ativa e o escopo básico.
    const officialSource = (accountId: string, platform: string) =>
      platform === 'instagram' &&
      connectionRows.some((c) => c.account_id === accountId && c.status === 'active' && c.scopes.includes('instagram_business_basic'))
    const accountRefOf = (a: (typeof accounts)[number]) => ({ id: a.id, platform: a.platform, handle: a.handle, status: a.status })
    const ownPerson = creators.find((c) => c.kind === 'own')
    const me = ownPerson
      ? {
          creator_id: ownPerson.id,
          display_name: ownPerson.displayName,
          profiles: ownAccounts
            .filter((a) => a.creatorId === ownPerson.id)
            .map((a) => {
              const followers = followersOf.get(a.id) ?? null
              const experience = a.platform === 'linkedin' ? readExperience(a.platformData) : undefined
              return {
                id: a.id,
                platform: a.platform,
                handle: a.handle,
                display_name: a.displayName,
                bio: a.bio,
                category: a.category,
                followers,
                followers_null_reason: followers === null ? ('not_provided' as const) : null,
                status: a.status,
                last_synced_at: toSaoPauloIso(a.lastSyncedAt),
                ...(experience ? { experience } : {}),
                source: officialSource(a.id, a.platform) ? ('official' as const) : ('apify' as const),
              }
            }),
        }
      : null

    const platforms = platformArg.options.filter((p) => accounts.some((a) => a.platform === p))

    return {
      company,
      platforms,
      me,
      rivals: creators
        .filter((c) => c.kind === 'rival')
        .map((c) => ({
          creator_id: c.id,
          display_name: c.displayName,
          accounts: accounts.filter((a) => a.kind === 'rival' && a.creatorId === c.id).map(accountRefOf),
        })),
      references: accounts.filter((a) => a.kind === 'reference').map(accountRefOf),
      jobs_in_progress: jobs.map((j) => ({
        id: j.id,
        kind: j.kind,
        status: j.status as 'queued' | 'running',
        progress: j.progress,
        total: j.total,
        account_handle: j.accountHandle,
        created_at: toSaoPauloIso(j.createdAt)!,
      })),
      pipeline,
      business_profile,
      canvas_enabled: company.canvasEnabled,
      content_briefs: briefs.map((b) => ({
        platform: b.platform,
        created_at: toSaoPauloIso(b.createdAt)!,
        automatic: b.origin === 'automation' && b.originDetail === 'weekly_brief',
      })),
      stale_cards: {
        count: staleCount?.n ?? 0,
        threshold_days: STALE_CARD_DAYS,
        items: [...staleItems].map(({ id, title, status, platform, days_stale }) => ({ id, title, status, platform, days_stale })),
      },
      week_quota,
      knowledge,
      playbooks: PROMPTS.map((p) => ({ name: p.name, title: p.title, when_to_use: p.whenToUse })),
      connections: [...connectionRows].map((c) => ({
        platform: c.platform,
        status: c.status,
        username: c.username,
        can_publish: c.can_publish,
        expires_at: toSaoPauloIso(c.expires_at),
        expiring_soon: c.expiring_soon,
      })),
    }
  })
}

const STATUS_PT = { active: 'ativa', not_found: 'não encontrada', paused: 'pausada' } as const

const NETWORK_PT = { instagram: 'Instagram', linkedin: 'LinkedIn' } as const

/** Resumo em texto do workspace: é o que o modelo lê primeiro. */
export function summarizeWorkspace(w: Workspace): string {
  const lines = [`Company: ${w.company.name}${w.company.niche ? ` (nicho: ${w.company.niche})` : ' (nicho não informado)'}.`]
  lines.push(`Redes: ${w.platforms.length ? w.platforms.map((p) => NETWORK_PT[p]).join(', ') : 'nenhuma conta cadastrada'}.`)
  if (!w.me || w.me.profiles.length === 0) {
    lines.push('Conta própria: nenhuma cadastrada (use `add_account` com kind `own`).')
  } else {
    lines.push(`Você: ${w.me.display_name}.`)
    for (const p of w.me.profiles) {
      lines.push(
        `- ${NETWORK_PT[p.platform]} @${p.handle}: ${fmtNumber(p.followers)} seguidores (${STATUS_PT[p.status]})` +
          `${p.category ? `; ${p.category}` : ''}${p.experience?.length ? `; ${p.experience.length} experiências no perfil` : ''}.`,
      )
    }
  }
  const people = (r: Workspace['rivals'][number]) =>
    `${r.display_name} (${r.accounts.map((a) => `${NETWORK_PT[a.platform]} @${a.handle}`).join(', ') || 'sem contas'})`
  lines.push(`Perfis de inspiração acompanhados (${w.rivals.length}): ${w.rivals.length ? w.rivals.map(people).join('; ') : 'nenhum'}.`)
  const handles = (list: Workspace['references']) => list.map((a) => `@${a.handle} (${NETWORK_PT[a.platform]})`).join(', ')
  lines.push(`Perfis de inspiração só com posts analisados (${w.references.length}): ${w.references.length ? handles(w.references) : 'nenhuma'}.`)
  lines.push(`Jobs em andamento: ${w.jobs_in_progress.length}.`)
  const p = w.pipeline
  lines.push(`Pipeline: ${p.idea} ideias, ${p.script} roteiros, ${p.ready} prontos, ${p.published} publicados.`)
  const stale = w.stale_cards
  const oldest = stale.items[0]
  if (stale.count > 0 && oldest) {
    lines.push(
      `Cards parados há mais de ${stale.threshold_days} dias: ${stale.count} (o mais antigo: "${oldest.title}" em ${OPEN_STATUS_PT[oldest.status]} há ${oldest.days_stale} d). ` +
        'Pergunte se a pessoa quer retomar, adaptar ou apagar; não mexa sem o "sim".',
    )
  }
  lines.push(
    w.business_profile.filled
      ? 'Perfil de negócio: preenchido — chame `get_business_profile` antes de criar ideias ou roteiros.'
      : 'Perfil de negócio: não preenchido (peça à pessoa ou use `update_business_profile`).',
  )
  lines.push(
    w.content_briefs.length
      ? `Brief de desempenho: ${w.content_briefs.map((b) => `${NETWORK_PT[b.platform]} (${b.created_at.slice(0, 10)})`).join(', ')} — leia com \`get_content_brief\` antes de ideias e roteiros.`
      : 'Brief de desempenho: nenhum (rode `analisar_meu_conteudo` e guarde o brief).',
  )
  if (w.canvas_enabled) lines.push('Carrossel: a pessoa usa o Canva do app artify — crie carrossel novo lá (`get_canvas_kit`, `create_canvas`, `set_canvas_page`).')
  const q = w.week_quota
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  lines.push(
    q.target === null
      ? `Semana ${dm(q.week_start)}–${dm(q.week_end)}: meta não informada (weekly_videos), ${plural(q.published, 'publicado', 'publicados')}, ${plural(q.planned, 'agendado', 'agendados')}.`
      : `Semana ${dm(q.week_start)}–${dm(q.week_end)}: meta ${q.target}, ${plural(q.published, 'publicado', 'publicados')}, ${plural(q.planned, 'agendado', 'agendados')}, falta ${q.remaining}.`,
  )
  lines.push(
    w.knowledge.ready + w.knowledge.processing > 0
      ? `Base de conhecimento: ${w.knowledge.ready} ${w.knowledge.ready === 1 ? 'item pronto' : 'itens prontos'}${w.knowledge.processing ? ` (${w.knowledge.processing} lendo)` : ''} — use \`search_knowledge\` ao criar.`
      : 'Base de conhecimento: vazia.',
  )
  lines.push(
    w.business_profile.voice_guide === 'auto'
      ? 'Guia de voz: automático — está no `get_business_profile`.'
      : w.business_profile.voice_guide === 'manual'
        ? 'Guia de voz: editado pela pessoa — está no `get_business_profile`.'
        : 'Guia de voz: ainda não gerado (precisa de 5 posts próprios analisados).',
  )
  lines.push(
    w.connections.length
      ? `Redes conectadas para publicar: ${w.connections
          .map((c) => `${NETWORK_PT[c.platform]} (${c.can_publish ? 'publica' : c.status === 'active' ? 'sem permissão de publicar' : c.status}${c.expiring_soon ? ', vence em breve' : ''})`)
          .join(', ')}.`
      : 'Nenhuma rede conectada para publicar (Conexões → Minhas redes no app).',
  )
  lines.push(`Playbooks (chame \`get_playbook\`): ${w.playbooks.map((x) => x.name).join(', ')}`)
  return lines.join('\n')
}

export const getWorkspaceTool: ToolDef<z.ZodObject<{}>, typeof WorkspaceOutput> = {
  name: 'get_workspace',
  title: 'Contexto do workspace',
  description:
    'Chame no início da conversa: devolve a company (nome e nicho), as redes em uso (`platforms`: Instagram e/ou ' +
    'LinkedIn), você (`me`: o perfil de cada rede com @, bio, seguidores e, no LinkedIn, as experiências), os ' +
    'perfis de inspiração (os acompanhados, agrupados por pessoa, e os só com posts analisados pelo link), jobs em andamento e a contagem da pipeline por ' +
    'status. Quando o usuário falar de uma rede ("quero produzir conteúdo do meu LinkedIn"), use o perfil dela ' +
    'daqui e passe `platform` nas outras tools. Use também para conferir o estado antes de criar algo.',
  input: z.object({}),
  output: WorkspaceOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, _args, tc) {
    const data = await getWorkspace(tc.deps, ctx)
    return { summary: summarizeWorkspace(data), data }
  },
}

/**
 * Recurso `autor://workspace`: o mesmo JSON de `get_workspace` para a company
 * única do usuário. Com várias, um texto pedindo a tool com `company` (recurso
 * não tem argumento), com as opções.
 */
export async function readWorkspaceResource(tc: ToolContext): Promise<{ uri: string; mimeType: string; text: string }> {
  try {
    const ctx = await resolveToolCompany(tc.deps.sql, {
      userId: tc.userId,
      isPlatformAdmin: tc.isPlatformAdmin,
      action: 'mcp resource workspace',
      originDetail: clientLabel(tc.clientName, tc.clientId),
    })
    const data = await getWorkspace(tc.deps, ctx)
    return { uri: WORKSPACE_URI, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }
  } catch (err) {
    if (!(err instanceof ActionError) || err.code !== 'company_required') throw err
    const options = ((err.data?.options ?? []) as CompanyOption[])
      .map((o) => `- ${o.name}${o.own_handle ? ` (@${o.own_handle})` : ''}: ${o.id}`)
      .join('\n')
    const text =
      'Você tem acesso a mais de uma company, e o recurso não sabe qual mostrar. ' +
      'Chame a tool `get_workspace` passando `company` (id, nome ou @ da conta própria).' +
      (options ? `\nOpções:\n${options}` : '')
    return { uri: WORKSPACE_URI, mimeType: 'text/plain', text }
  }
}

// ---------------------------------------------------------------------------
// list_companies (superadmin)
// ---------------------------------------------------------------------------

const ListCompaniesInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Filtra por parte do nome da company, do @ da conta própria ou do e-mail do dono.'),
})

const ListCompaniesOutput = z.object({
  companies: z.array(
    z.object({ id: z.string(), name: z.string(), own_handle: z.string().nullable(), owner_email: z.string().nullable() }),
  ),
})

/** Sem acento, minúsculo: a busca do `query` não depende de caixa nem de acento. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export const listCompaniesTool: ToolDef<typeof ListCompaniesInput, typeof ListCompaniesOutput> = {
  name: 'list_companies',
  title: 'Listar companies (superadmin)',
  description:
    'Só para superadmin. Use para achar a company de um cliente antes de agir nela: devolve id, nome, @ da conta ' +
    'própria e e-mail do dono. Depois passe `company` (id, nome ou @) nas outras tools.',
  input: ListCompaniesInput,
  output: ListCompaniesOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  adminOnly: true,
  async handler(ctx, args, tc) {
    if (!tc.isPlatformAdmin) throw new ActionError('forbidden', 'list_companies é só para superadmin')
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      tx.execute<{ company_id: string; name: string; own_handle: string | null; owner_email: string | null }>(
        dsql`select company_id, name, own_handle, owner_email from public.admin_companies()`,
      ),
    )
    const q = args.query ? fold(args.query.replace(/^@/, '')) : null
    const companies = [...rows]
      .map((r) => ({ id: r.company_id, name: r.name, own_handle: r.own_handle, owner_email: r.owner_email }))
      .filter((c) => !q || [c.name, c.own_handle, c.owner_email].some((v) => v !== null && fold(v).includes(q)))
    const lines = [
      `${companies.length} companies${args.query ? ` para "${args.query}"` : ''}.`,
      ...companies.map(
        (c) => `- ${c.name}${c.own_handle ? ` (@${c.own_handle})` : ''}${c.owner_email ? `, dono ${c.owner_email}` : ''}: ${c.id}`,
      ),
    ]
    return { summary: lines.join('\n'), data: { companies } }
  },
}
