import type { JobKind } from './labels'

/** I — kinds que gravam `job_item` (coletas de posts). Espelho do `packages/jobs`. */
export const JOB_ITEM_KINDS: readonly JobKind[] = ['ingest_account', 'sync_account', 'analyze_url']

/** I — kinds que a pessoa pode cancelar. Espelho do `CANCELABLE_JOB_KINDS` do `core` (o web não importa a raiz). */
export const CANCELABLE_JOB_KINDS: readonly JobKind[] = [
  'ingest_account',
  'sync_account',
  'analyze_url',
  'sync_profile',
  'collect_comments',
  'research_day',
  'collect_knowledge',
]

/** `job_item.fate` (texto com check no banco). */
export type JobItemFate = 'new' | 'existing' | 'skipped_old' | 'skipped_pinned'

export const FATE_LABELS: Record<JobItemFate, string> = {
  new: 'Novo',
  existing: 'Já existia',
  skipped_old: 'Fora da janela',
  skipped_pinned: 'Fixado antigo',
}

export type FateFilter = 'all' | 'new' | 'existing' | 'skipped'

export const matchesFate = (fate: JobItemFate, filter: FateFilter): boolean =>
  filter === 'all' || (filter === 'skipped' ? fate.startsWith('skipped') : fate === filter)

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "3 itens: 1 novo, 1 já existia, 1 descartado" (só os destinos que aparecem). */
export function summarizeItems(fates: JobItemFate[]): string {
  const count = (f: FateFilter) => fates.filter((x) => matchesFate(x, f)).length
  const parts = [
    count('new') && plural(count('new'), 'novo', 'novos'),
    count('existing') && `${count('existing')} já ${count('existing') === 1 ? 'existia' : 'existiam'}`,
    count('skipped') && plural(count('skipped'), 'descartado', 'descartados'),
  ].filter(Boolean)
  const head = plural(fates.length, 'item', 'itens')
  return parts.length ? `${head}: ${parts.join(', ')}` : head
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

/**
 * Legenda, capa e link a partir do bruto, para item descartado (sem post gravado). Cobre os campos do
 * actor do Instagram (`caption`, `displayUrl`, `url`), do LinkedIn (`content`, `postImages`, `linkedinUrl`)
 * e da Meta (`caption`, `thumbnailUrl`/`mediaUrl`, `permalink`).
 */
export function rawPreview(raw: unknown): { caption: string | null; thumbnail: string | null; url: string | null } {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const images = Array.isArray(r.postImages) ? (r.postImages as { url?: unknown }[]) : []
  return {
    caption: str(r.caption) ?? str(r.content),
    thumbnail: str(r.displayUrl) ?? str(r.thumbnailUrl) ?? str(r.mediaUrl) ?? str(images[0]?.url),
    url: str(r.url) ?? str(r.permalink) ?? str(r.linkedinUrl),
  }
}
