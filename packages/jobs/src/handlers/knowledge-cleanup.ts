import { KNOWLEDGE_UPLOAD_PENDING_HOURS } from '../config.js'
import type { JobDeps } from '../deps.js'

const BATCH = 100

/**
 * Base de conhecimento, na rotina `card_media_cleanup` (3h30): apaga do bucket `knowledge-files` os
 * objetos da lixeira (`knowledge_file_trash`, cheia pelo trigger ao apagar o item) cujo `purge_after`
 * passou, e apaga os uploads nunca concluídos (sem job) com mais de 24 h; o trigger joga o arquivo
 * deles na lixeira da rodada seguinte. `scope` limita às companies dadas (testes).
 */
export async function cleanupKnowledgeFiles(
  deps: Pick<JobDeps, 'sql' | 'knowledgeFiles' | 'now'>,
  scope: { companyIds?: string[] } = {},
): Promise<{ removed: number; staleUploads: number }> {
  const { sql, knowledgeFiles } = deps
  if (!knowledgeFiles) return { removed: 0, staleUploads: 0 }
  const prefixes = scope.companyIds?.map((c) => `${c}/%`)
  const inScope = prefixes ? sql`and path like any(${prefixes})` : sql``
  let removed = 0
  for (;;) {
    const rows = await sql<{ path: string }[]>`
      select path from public.knowledge_file_trash where purge_after <= now() ${inScope} order by purge_after limit ${BATCH}`
    if (rows.length === 0) break
    const paths = rows.map((r) => r.path)
    await knowledgeFiles.remove(paths)
    await sql`delete from public.knowledge_file_trash where path in ${sql(paths)}`
    removed += paths.length
    if (rows.length < BATCH) break
  }
  const cutoff = new Date(deps.now().getTime() - KNOWLEDGE_UPLOAD_PENDING_HOURS * 3_600_000).toISOString()
  const companyScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  const stale = await sql`
    delete from public.knowledge_item
    where input = 'upload' and status = 'processing' and job_id is null and created_at < ${cutoff} ${companyScope}
    returning id`
  console.log(`knowledge_cleanup: ${removed} arquivos apagados; ${stale.length} envios abandonados`)
  return { removed, staleUploads: stale.length }
}
