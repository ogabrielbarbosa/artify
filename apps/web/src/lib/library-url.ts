import type { AnalysisStatus, OutlierTier, PostFormat } from './labels'
import type { Platform, PlatformFilter } from './platform'
import type { PeriodValue } from './period'

/**
 * Estado da Biblioteca na URL, para os links de outras telas (Conexões, Dashboard) abrirem
 * a aba e os filtros certos: `?aba=inspiracao&conta=<id>&formato=reel,carousel&periodo=30d&...`.
 */

export type LibraryTab = 'meus' | 'inspiracao' | 'reddit'
export type PostKind = 'own' | 'rival' | 'reference'
export type PostSort = 'recent' | 'views' | 'outlier' | 'comments'
export type ViewMode = 'grid' | 'table'

export type LibraryState = {
  tab: LibraryTab
  view: ViewMode
  accountId?: string
  format: PostFormat[]
  period?: PeriodValue
  tier: (OutlierTier | 'none')[]
  analysis: AnalysisStatus[]
  sort: PostSort
  /** Busca semântica aplicada. */
  q?: string
  subredditId?: string
  minScore?: number
}

/** Kinds de conta de cada aba: perfis de inspiração juntam os acompanhados (`rival`) e os só analisados (`reference`). */
export const TAB_KINDS: Record<Exclude<LibraryTab, 'reddit'>, PostKind[]> = {
  meus: ['own'],
  inspiracao: ['rival', 'reference'],
}

export const KIND_TAB: Record<PostKind, Exclude<LibraryTab, 'reddit'>> = {
  own: 'meus',
  rival: 'inspiracao',
  reference: 'inspiracao',
}

const TABS: LibraryTab[] = ['meus', 'inspiracao', 'reddit']
/** Abas antigas (links e bookmarks de antes dos perfis de inspiração). */
const TAB_ALIAS = new Map<string, LibraryTab>([
  ['rivais', 'inspiracao'],
  ['referencias', 'inspiracao'],
])
/** Formatos de cada rede, na ordem dos filtros. */
export const FORMATS_BY_PLATFORM: Record<Platform, PostFormat[]> = {
  instagram: ['reel', 'carousel', 'image'],
  linkedin: ['text', 'image', 'document', 'video'],
}
const FORMATS: PostFormat[] = ['reel', 'carousel', 'image', 'text', 'document', 'video']

/** Formatos oferecidos para a rede do seletor global; em Todas, os de todas as redes. */
export function formatsFor(platform: PlatformFilter): PostFormat[] {
  return platform ? FORMATS_BY_PLATFORM[platform] : FORMATS
}
const TIERS: (OutlierTier | 'none')[] = ['viral', 'hit', 'above_average', 'average', 'below_average', 'none']
const ANALYSIS: AnalysisStatus[] = ['done', 'pending', 'failed']
const SORT_PARAM: Record<PostSort, string> = {
  recent: 'recentes',
  views: 'views',
  outlier: 'outlier',
  comments: 'comentarios',
}
const DAY = /^\d{4}-\d{2}-\d{2}$/

function list<T extends string>(raw: string | null, allowed: readonly T[]): T[] {
  if (!raw) return []
  const wanted = new Set(raw.split(','))
  return allowed.filter((v) => wanted.has(v))
}

function period(params: URLSearchParams): PeriodValue | undefined {
  const p = params.get('periodo')
  if (p === '7d' || p === '30d' || p === '90d') return { preset: p }
  const from = params.get('de')
  const to = params.get('ate')
  if (p === 'custom' && from && to && DAY.test(from) && DAY.test(to) && from <= to) return { preset: 'custom', from, to }
  return undefined
}

export function parseLibraryState(params: URLSearchParams): LibraryState {
  const aba = params.get('aba') ?? ''
  const tab = TABS.find((t) => t === aba) ?? TAB_ALIAS.get(aba) ?? 'meus'
  const sortParam = params.get('ordem')
  const sort = (Object.keys(SORT_PARAM) as PostSort[]).find((s) => SORT_PARAM[s] === sortParam) ?? 'recent'
  const score = Number(params.get('score'))
  return {
    tab,
    view: params.get('vista') === 'tabela' ? 'table' : 'grid',
    accountId: params.get('conta') || undefined,
    format: list(params.get('formato'), FORMATS),
    period: period(params),
    tier: list(params.get('outlier'), TIERS),
    analysis: list(params.get('analise'), ANALYSIS),
    sort,
    q: params.get('q')?.trim() || undefined,
    subredditId: params.get('subreddit') || undefined,
    minScore: params.has('score') && Number.isFinite(score) && score > 0 ? Math.trunc(score) : undefined,
  }
}

/** Só o que difere do padrão vai para a URL (links curtos). */
export function libraryQueryString(s: LibraryState): string {
  const p = new URLSearchParams()
  p.set('aba', s.tab)
  if (s.view === 'table') p.set('vista', 'tabela')
  if (s.accountId) p.set('conta', s.accountId)
  if (s.format.length) p.set('formato', s.format.join(','))
  if (s.period) {
    p.set('periodo', s.period.preset)
    if (s.period.preset === 'custom') {
      p.set('de', s.period.from)
      p.set('ate', s.period.to)
    }
  }
  if (s.tier.length) p.set('outlier', s.tier.join(','))
  if (s.analysis.length) p.set('analise', s.analysis.join(','))
  if (s.sort !== 'recent') p.set('ordem', SORT_PARAM[s.sort])
  if (s.q) p.set('q', s.q)
  if (s.subredditId) p.set('subreddit', s.subredditId)
  if (s.minScore) p.set('score', String(s.minScore))
  return p.toString()
}

const RETURN_KEY = 'biblioteca:query'

/** A Biblioteca guarda a própria query (aba e filtros) para o detalhe do post voltar para ela. */
export function rememberLibraryQuery(query: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, query)
  } catch {
    // Sem storage (aba privada, bloqueado): volta para a aba do post.
  }
}

/** Volta do detail: a última query da Biblioteca nesta aba do navegador ou, sem ela, a aba do tipo de conta. */
export function libraryReturnHref(kind: PostKind): string {
  let query: string | null = null
  try {
    query = sessionStorage.getItem(RETURN_KEY)
  } catch {
    query = null
  }
  return `/biblioteca?${query || `aba=${KIND_TAB[kind]}`}`
}
