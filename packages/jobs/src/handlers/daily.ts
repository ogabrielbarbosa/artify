import { and, eq, inArray } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { JobDeps, JobOrigin } from '../deps.js'
import { COMMENTS_RETENTION_DAYS, COMMENTS_SCOPE } from '../config.js'
import { enqueueCollectComments, enqueueSync, enqueueSyncProfile } from '../enqueue.js'
import { INSIGHTS_SCOPE } from './official-insights.js'

const DAILY_SYNC_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_sync', createdBy: null }

const DAILY_PROFILES_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_profiles', createdBy: null }

/**
 * Um `sync_account` por conta `active` de tipo `own` ou `rival`, em todas as
 * companies. Cada conta é enfileirada à parte (job + envio atômicos): uma que
 * falha é registrada no log e não impede as outras.
 */
export async function dailySync(deps: JobDeps): Promise<void> {
  const accounts = await createServiceDb(deps.sql)
    .select({ id: schema.account.id, companyId: schema.account.companyId })
    .from(schema.account)
    .where(and(eq(schema.account.status, 'active'), inArray(schema.account.kind, ['own', 'rival'])))

  for (const a of accounts) {
    try {
      await enqueueSync(deps, { companyId: a.companyId, accountId: a.id, ...DAILY_SYNC_ORIGIN })
    } catch (err) {
      console.error(`dailySync: falhou ao enfileirar a conta ${a.id} (company ${a.companyId})`, err)
    }
  }
}

/**
 * Um `sync_profile` por conta `active` (own, rival e reference), em todas as
 * companies. Mesmo isolamento de falhas do `dailySync`.
 */
export async function dailyProfiles(deps: JobDeps): Promise<void> {
  const accounts = await createServiceDb(deps.sql)
    .select({ id: schema.account.id, companyId: schema.account.companyId })
    .from(schema.account)
    .where(eq(schema.account.status, 'active'))

  for (const a of accounts) {
    try {
      await enqueueSyncProfile(deps, { companyId: a.companyId, accountId: a.id, ...DAILY_PROFILES_ORIGIN })
    } catch (err) {
      console.error(`dailyProfiles: falhou ao enfileirar a conta ${a.id} (company ${a.companyId})`, err)
    }
  }
}

// C2 — métricas oficiais do Instagram
/**
 * Um `official_insights` por conta `own` de Instagram `active` com conexão
 * oficial ativa e o escopo de insights. Sem o Instagram oficial configurado,
 * nada. `scope` limita às companies dadas (testes no banco compartilhado).
 * Uma falha ao enfileirar é registrada e não impede as outras.
 */
export async function dailyOfficialInsights(
  deps: JobDeps,
  scope: { companyIds?: string[] } = {},
): Promise<number> {
  if (!deps.connections?.instagram) return 0
  const { sql } = deps
  const inScope = scope.companyIds ? sql`and a.company_id in ${sql(scope.companyIds)}` : sql``
  const rows = await sql<{ id: string; company_id: string }[]>`
    select a.id, a.company_id
    from public.account a
    join public.platform_connection pc on pc.account_id = a.id and pc.platform = 'instagram'
    where a.kind = 'own' and a.platform = 'instagram' and a.status = 'active'
      and pc.status = 'active' and pc.token_ciphertext is not null
      and (pc.expires_at is null or pc.expires_at > now())
      and ${INSIGHTS_SCOPE} = any (pc.scopes)
      ${inScope}`
  let sent = 0
  for (const r of rows) {
    try {
      await deps.enqueue('official_insights', { companyId: r.company_id, accountId: r.id })
      sent++
    } catch (err) {
      console.error(`dailyOfficialInsights: falhou ao enfileirar a conta ${r.id} (company ${r.company_id})`, err)
    }
  }
  return sent
}

// E — comentários e carrossel
const DAILY_COMMENTS_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_comments', createdBy: null }

/**
 * 3h: um `collect_comments` por conta `own` ativa do Instagram com conexão
 * oficial ativa e o escopo de comentários (sem outro na fila ou rodando), e a
 * retenção do comentário cru (90 dias). Falha de uma conta não para as outras.
 */
export async function dailyComments(deps: JobDeps): Promise<{ enqueued: number; deleted: number }> {
  const { sql } = deps
  const deleted = await sql`
    delete from public.audience_comment
    where commented_at < now() - make_interval(days => ${COMMENTS_RETENTION_DAYS})
    returning id`
  const accounts = await sql<{ id: string; company_id: string }[]>`
    select a.id, a.company_id from public.account a
    join public.platform_connection pc on pc.account_id = a.id and pc.platform = 'instagram'
    where a.kind = 'own' and a.platform = 'instagram' and a.status = 'active'
      and pc.status = 'active' and (pc.expires_at is null or pc.expires_at > now())
      and ${COMMENTS_SCOPE} = any (pc.scopes)
      and not exists (
        select 1 from public.job j
        where j.account_id = a.id and j.kind = 'collect_comments' and j.status in ('queued', 'running'))`
  let enqueued = 0
  for (const a of accounts) {
    try {
      await enqueueCollectComments(deps, { companyId: a.company_id, accountId: a.id, ...DAILY_COMMENTS_ORIGIN })
      enqueued++
    } catch (err) {
      console.error(`dailyComments: falhou ao enfileirar a conta ${a.id} (company ${a.company_id})`, err)
    }
  }
  return { enqueued, deleted: deleted.length }
}
