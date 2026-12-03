import type { Sql } from '@repo/db'
import type { UsageEvent } from '@repo/integrations'
import { currentUsageContext } from './context.js'

export type UsageRecorder = ((e: UsageEvent) => void) & {
  /** Espera as gravações em andamento (testes e desligamento). */
  flush(): Promise<void>
}

/**
 * Ouvinte de custo (`setUsageListener`): grava `usage_event` com o contexto do job. Não espera nem
 * lança: falha ao gravar custo só vai para o log, a chamada que gerou o custo segue.
 */
export function createUsageRecorder(sql: Sql): UsageRecorder {
  const pending = new Set<Promise<void>>()

  const record = ((e: UsageEvent) => {
    const ctx = currentUsageContext()
    const gemini = e.provider === 'gemini' ? e : null
    const p = sql`
      insert into public.usage_event (
        company_id, provider, operation, sku, input_tokens, output_tokens, cached_tokens, search_queries,
        images, cost_usd, external_id, queue, boss_job_id, job_id, post_id, account_id, content_kind
      ) values (
        ${ctx?.companyId ?? null}, ${e.provider}, ${e.operation}, ${e.sku},
        ${gemini?.inputTokens ?? 0}, ${gemini?.outputTokens ?? 0}, ${gemini?.cachedTokens ?? 0},
        ${gemini?.searchQueries ?? 0}, ${gemini?.images ?? 0},
        ${e.provider === 'apify' ? e.costUsd : null}, ${e.provider === 'apify' ? e.externalId : null},
        ${ctx?.queue ?? null}, ${ctx?.bossJobId ?? null}, ${ctx?.jobId ?? null}, ${ctx?.postId ?? null},
        ${ctx?.accountId ?? null},
        (select public.post_media_kind(p.platform, p.format) from public.post p where p.id = ${ctx?.postId ?? null})
      )`
      .then(() => undefined)
      .catch((err: unknown) => console.warn('usage: não consegui gravar o custo', err))
      .finally(() => pending.delete(p))
    pending.add(p)
  }) as UsageRecorder

  record.flush = async () => {
    await Promise.all([...pending])
  }
  return record
}
