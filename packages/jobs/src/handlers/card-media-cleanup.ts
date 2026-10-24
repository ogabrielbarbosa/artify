import type { JobDeps } from '../deps.js'

const BATCH = 100
const PENDING_MAX_HOURS = 24

/**
 * Rotina diária (03:30): apaga do Storage os objetos da lixeira
 * (`card_media_trash`, em lotes de 100) cujo `purge_after` passou (2 h depois
 * de apagada a linha: a URL de upload assinada venceu, então um reenvio
 * tardio também sai) e depois as linhas da lixeira; apaga as
 * linhas `pending` com mais de 24 h (o trigger joga o objeto, se houver, na
 * lixeira da rodada seguinte). `scope` limita às companies dadas (testes).
 */
export async function cleanupCardMedia(
  deps: Pick<JobDeps, 'sql' | 'cardMedia' | 'now'>,
  scope: { companyIds?: string[] } = {},
): Promise<{ removed: number; stalePending: number }> {
  const { sql, cardMedia } = deps
  if (!cardMedia) return { removed: 0, stalePending: 0 }
  const prefixes = scope.companyIds?.map((c) => `${c}/%`)
  const inScope = prefixes ? sql`and path like any(${prefixes})` : sql``
  let removed = 0
  for (;;) {
    const rows = await sql<{ path: string }[]>`
      select path from public.card_media_trash where purge_after <= now() ${inScope} order by purge_after limit ${BATCH}`
    if (rows.length === 0) break
    const paths = rows.map((r) => r.path)
    await cardMedia.remove(paths)
    await sql`delete from public.card_media_trash where path in ${sql(paths)}`
    removed += paths.length
    if (rows.length < BATCH) break
  }
  const cutoff = new Date(deps.now().getTime() - PENDING_MAX_HOURS * 3_600_000).toISOString()
  const pendingScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  const stale = await sql`
    delete from public.card_media where status = 'pending' and created_at < ${cutoff} ${pendingScope} returning id`
  console.log(`card_media_cleanup: ${removed} objetos apagados; ${stale.length} uploads pendentes abandonados`)
  return { removed, stalePending: stale.length }
}

/** H — retenção da `card_activity` (30 dias), na mesma rotina diária. */
export const CARD_ACTIVITY_DAYS = 30
export async function cleanupCardActivity(
  deps: Pick<JobDeps, 'sql' | 'now'>,
  scope: { companyIds?: string[] } = {},
): Promise<number> {
  const { sql } = deps
  const cutoff = new Date(deps.now().getTime() - CARD_ACTIVITY_DAYS * 86_400_000).toISOString()
  const inScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  const rows = await sql`delete from public.card_activity where created_at < ${cutoff} ${inScope} returning id`
  return rows.length
}
