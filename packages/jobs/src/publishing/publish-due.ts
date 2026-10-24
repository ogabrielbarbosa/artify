import type { Platform } from '@repo/db'
import { PUBLISH_DUE_BATCH, PUBLISH_MISSED_AFTER_HOURS } from '../config.js'
import { safeErrorText } from '../connections/store.js'
import type { JobDeps } from '../deps.js'
import { PublishStateError, requestPublish, type PublishErrorCode } from './transitions.js'

export const MISSED_SCHEDULE_MESSAGE = 'O horário passou com o servidor fora do ar; publique agora ou reagende'

async function failScheduled(deps: Pick<JobDeps, 'sql'>, cardId: string, code: PublishErrorCode, message: string) {
  const rows = await deps.sql`
    update public.pipeline_card
    set publish_status = 'failed', auto_publish = false, publish_error_code = ${code}, publish_error = ${message}
    where id = ${cardId} and publish_status = 'scheduled' returning id`
  return rows.length > 0
}

/**
 * Cron `publish_due` (a cada 5 min): os agendados vencidos viram `publishing`
 * pela mesma transição do "publicar agora" (origem `automation`). Atrasado mais
 * de 6 h → `missed_schedule`; sem conta própria da rede → `not_connected`. A
 * transição é condicional e a fila é exclusiva por card: duas rodadas nunca
 * geram dois jobs. `scope` limita às companies dadas (testes).
 */
export async function publishDue(
  deps: Pick<JobDeps, 'sql' | 'enqueue' | 'now'>,
  scope: { companyIds?: string[] } = {},
): Promise<{ queued: number; missed: number; notConnected: number }> {
  const { sql } = deps
  const inScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  const due = await sql<
    { id: string; company_id: string; platform: Platform; planned_for: string; publish_requested_by: string | null }[]
  >`
    select id, company_id, platform, planned_for, publish_requested_by from public.pipeline_card
    where publish_status = 'scheduled' and auto_publish and planned_for <= now() ${inScope}
    order by planned_for limit ${PUBLISH_DUE_BATCH}`
  const out = { queued: 0, missed: 0, notConnected: 0 }
  const missedBefore = deps.now().getTime() - PUBLISH_MISSED_AFTER_HOURS * 3_600_000
  for (const c of due) {
    try {
      if (new Date(c.planned_for).getTime() < missedBefore) {
        if (await failScheduled(deps, c.id, 'missed_schedule', MISSED_SCHEDULE_MESSAGE)) out.missed++
        continue
      }
      const [account] = await sql<{ id: string }[]>`
        select id from public.account where company_id = ${c.company_id} and platform = ${c.platform} and kind = 'own'`
      if (!account) {
        const msg = 'Não há conta própria nessa rede; cadastre e conecte em Conexões → Minhas redes'
        if (await failScheduled(deps, c.id, 'not_connected', msg)) out.notConnected++
        continue
      }
      await requestPublish(deps, {
        companyId: c.company_id,
        cardId: c.id,
        accountId: account.id,
        force: false,
        origin: 'automation',
        originDetail: 'publish_due',
        createdBy: c.publish_requested_by,
      })
      out.queued++
    } catch (err) {
      if (err instanceof PublishStateError) continue
      console.error(`publish_due: card ${c.id}:`, safeErrorText(err))
    }
  }
  if (due.length) console.log(`publish_due: ${out.queued} na fila, ${out.missed} atrasados, ${out.notConnected} sem conta`)
  return out
}
