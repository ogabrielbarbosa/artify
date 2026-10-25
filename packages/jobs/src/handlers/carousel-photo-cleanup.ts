import { CAROUSEL_PHOTO_PENDING_HOURS } from '../config.js'
import type { JobDeps } from '../deps.js'

const BATCH = 100

/**
 * Rotina diária (cron `carousel_photo_cleanup`, 3h50): apaga as fotos do
 * carrossel cujo envio não foi concluído (`ready = false`) há mais de 24 h:
 * primeiro o objeto do bucket `carousel-photos` (pode nem existir), depois a
 * linha. `scope` limita às companies dadas (testes).
 */
export async function cleanupCarouselPhotos(
  deps: Pick<JobDeps, 'sql' | 'carouselPhotos' | 'now'>,
  scope: { companyIds?: string[] } = {},
): Promise<number> {
  const { sql, carouselPhotos } = deps
  if (!carouselPhotos) return 0
  const cutoff = new Date(deps.now().getTime() - CAROUSEL_PHOTO_PENDING_HOURS * 3_600_000).toISOString()
  const inScope = scope.companyIds ? sql`and company_id in ${sql(scope.companyIds)}` : sql``
  let removed = 0
  for (;;) {
    const rows = await sql<{ id: string; path: string }[]>`
      select id, path from public.carousel_photo
      where not ready and created_at < ${cutoff} ${inScope}
      order by created_at limit ${BATCH}`
    if (rows.length === 0) break
    await carouselPhotos.remove(rows.map((r) => r.path))
    await sql`delete from public.carousel_photo where id in ${sql(rows.map((r) => r.id))} and not ready`
    removed += rows.length
    if (rows.length < BATCH) break
  }
  console.log(`carousel_photo_cleanup: ${removed} fotos de envio não concluído apagadas`)
  return removed
}
