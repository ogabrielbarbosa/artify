import type { Platform, Sql } from '@repo/db'
import {
  VOICE_GUIDE_MAX_AGE_DAYS,
  VOICE_GUIDE_MIN_POSTS,
  VOICE_GUIDE_NEW_POSTS,
} from '../config.js'

/**
 * "Post com texto": de conta `own`, análise `done`, com legenda de 40+ caracteres ou transcrição não
 * vazia na análise mais recente. Fragmento SQL sobre `p` (post) e `a` (account).
 */
const HAS_TEXT = `
  a.kind = 'own' and p.analysis_status = 'done'
  and (
    char_length(btrim(coalesce(p.caption, ''))) >= 40
    or btrim(coalesce((
      select pa.transcript from public.post_analysis pa
      where pa.post_id = p.id order by pa.created_at desc limit 1
    ), '')) <> ''
  )`

/** Posts com texto da company, por rede (conexão privilegiada). */
export async function textPostCounts(sql: Sql, companyId: string): Promise<Record<Platform, number>> {
  const rows = await sql.unsafe<{ platform: Platform; n: number }[]>(
    `select p.platform, count(*)::int as n
     from public.post p
     join public.account a on a.id = p.account_id and a.company_id = p.company_id
     where p.company_id = $1 and ${HAS_TEXT}
     group by p.platform`,
    [companyId],
  )
  const out: Record<Platform, number> = { instagram: 0, linkedin: 0 }
  for (const r of rows) out[r.platform] = r.n
  return out
}

export async function countTextPosts(sql: Sql, companyId: string): Promise<number> {
  const c = await textPostCounts(sql, companyId)
  return c.instagram + c.linkedin
}

/** SQL de "post com texto", para quem lê os posts do guia com os mesmos critérios. */
export const VOICE_TEXT_POST_SQL = HAS_TEXT

/**
 * Hora de gerar o guia: nunca com fonte `manual`; com pelo menos `VOICE_GUIDE_MIN_POSTS` posts com texto
 * e (sem guia, ou `VOICE_GUIDE_NEW_POSTS` posts novos desde a última geração, ou guia com mais de
 * `VOICE_GUIDE_MAX_AGE_DAYS` dias e ao menos um post novo).
 */
export async function voiceGuideDue(sql: Sql, companyId: string, now: Date): Promise<boolean> {
  const [bp] = await sql<{ voice_guide: string | null; source: string | null; post_count: number; updated_at: string | null }[]>`
    select voice_guide, voice_guide_source as source, voice_guide_post_count as post_count,
      voice_guide_updated_at as updated_at
    from public.business_profile where company_id = ${companyId}`
  if (bp?.source === 'manual') return false
  const n = await countTextPosts(sql, companyId)
  if (n < VOICE_GUIDE_MIN_POSTS) return false
  if (!bp || bp.voice_guide === null) return true
  if (n - bp.post_count >= VOICE_GUIDE_NEW_POSTS) return true
  const old = bp.updated_at !== null && new Date(bp.updated_at).getTime() < now.getTime() - VOICE_GUIDE_MAX_AGE_DAYS * 86_400_000
  return old && n > bp.post_count
}
