import { schema, type Sql } from '@repo/db'
import { JOB_ITEM_RAW_MAX_BYTES } from '../config.js'

export type JobItemFate = (typeof schema.JOB_ITEM_FATES)[number]
export type JobItem = { position: number; externalId: string | null; postId: string | null; fate: JobItemFate; raw: unknown }

/** Bruto acima do teto vira um marcador (evita linha gigante por carrossel com muitos slides). */
export function boundedRaw(raw: unknown): unknown {
  const text = JSON.stringify(raw ?? null)
  const bytes = Buffer.byteLength(text, 'utf8')
  return bytes > JOB_ITEM_RAW_MAX_BYTES ? { truncated: true, bytes } : (raw ?? null)
}

/**
 * I — itens da coleta (spec §3.2): o que a rede devolveu e o destino de cada um. Idempotente por job:
 * num retry, apaga os do job e grava de novo, numa transação só.
 */
export async function saveJobItems(
  sql: Sql,
  a: { companyId: string; jobId: string; source: 'apify' | 'official'; items: JobItem[] },
): Promise<void> {
  const rows = a.items.map((i) => ({
    position: i.position,
    external_id: i.externalId,
    post_id: i.postId,
    fate: i.fate,
    raw: boundedRaw(i.raw),
  }))
  await sql.begin(async (tx) => {
    await tx`delete from public.job_item where job_id = ${a.jobId}`
    if (rows.length === 0) return
    await tx`
      insert into public.job_item (company_id, job_id, position, external_id, post_id, fate, raw, source)
      select ${a.companyId}, ${a.jobId}, x.position, x.external_id, x.post_id, x.fate, coalesce(x.raw, 'null'::jsonb), ${a.source}
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        as x(position int, external_id text, post_id uuid, fate text, raw jsonb)`
    // `null` do JSON vira NULL de SQL no recordset; o coalesce guarda o jsonb `null` (fonte sem `raw`).
  })
}
