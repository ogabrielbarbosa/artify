import type { AnalysisStatus, OutlierTier, PostFormat } from './labels'
import type { Platform, PlatformFilter } from './platform'
import type { PeriodValue } from './period'

/**
 * Estado de Meus posts (`/biblioteca`) e da Base de conhecimento (`/base`) na URL, para os links de
 * outras telas abrirem a aba e os filtros certos: `/base?aba=conteudos&conta=<id>&formato=reel&periodo=30d`,
 * `/base?aba=pesquisa&dia=2026-10-18` ou `/biblioteca?ordem=views`.
 */

/** Telas: Meus posts (só a aba `meus`) e a Base (as outras). */
export type LibraryPage = 'meus' | 'base'
export type BaseTab = 'pesquisa' | 'perfis' | 'conteudos' | 'artigos'
export type LibraryTab = 'meus' | BaseTab
/** Abas de posts (as que têm kinds de conta). */
export type PostTab = 'meus' | 'conteudos'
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
  /** Dia da Pesquisa do dia (`YYYY-MM-DD`); ausente = hoje (ou o último dia com pesquisa). */
  day?: string
}

/** Kinds de conta de cada aba: perfis de inspiração juntam os acompanhados (`rival`) e os só analisados (`reference`). */
export const TAB_KINDS: Record<PostTab, PostKind[]> = {
  meus: ['own'],
  conteudos: ['rival', 'reference'],
}

export const KIND_TAB: Record<PostKind, PostTab> = {
  own: 'meus',
  rival: 'conteudos',
  reference: 'conteudos',
}

export const isPostTab = (tab: LibraryTab): tab is PostTab => tab === 'meus' || tab === 'conteudos'

/** Caminho da tela de cada aba. */
export const tabPath = (tab: LibraryTab): string => (tab === 'meus' ? '/biblioteca' : '/base')

const BASE_TABS: BaseTab[] = ['pesquisa', 'perfis', 'conteudos', 'artigos']
/** Abas antigas (links e bookmarks de antes da Base de conhecimento). */
const TAB_ALIAS = new Map<string, BaseTab>([
  ['inspiracao', 'conteudos'],
  ['rivais', 'conteudos'],
  ['referencias', 'conteudos'],
  ['reddit', 'pesquisa'],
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

/** `YYYY-MM-DD` que existe no calendário (`2026-02-30` não passa). */
function validDay(d: string | null): d is string {
  if (!d || !DAY.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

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

export function parseLibraryState(params: URLSearchParams, page: LibraryPage): LibraryState {
  const aba = params.get('aba') ?? ''
  const tab: LibraryTab = page === 'meus' ? 'meus' : (BASE_TABS.find((t) => t === aba) ?? TAB_ALIAS.get(aba) ?? 'pesquisa')
  const sortParam = params.get('ordem')
  const sort = (Object.keys(SORT_PARAM) as PostSort[]).find((s) => SORT_PARAM[s] === sortParam) ?? 'recent'
  const dia = params.get('dia')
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
    day: validDay(dia) ? dia : undefined,
  }
}

/** Só o que difere do padrão vai para a URL (links curtos). */
export function libraryQueryString(s: LibraryState): string {
  const p = new URLSearchParams()
  if (s.tab !== 'meus') p.set('aba', s.tab)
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
  if (s.day) p.set('dia', s.day)
  return p.toString()
}

/** Caminho + query do estado (sem `?` quando não há query). */
export function libraryHref(s: LibraryState): string {
  const q = libraryQueryString(s)
  return q ? `${tabPath(s.tab)}?${q}` : tabPath(s.tab)
}

/** Link da aba de posts do tipo de conta (`/biblioteca` ou `/base?aba=conteudos`). */
export const kindTabHref = (kind: PostKind): string => {
  const tab = KIND_TAB[kind]
  return tab === 'meus' ? '/biblioteca' : `/base?aba=${tab}`
}

const RETURN_KEY = 'biblioteca:href'

/** A tela de posts guarda o próprio link (aba e filtros) para o detalhe do post voltar para ela. */
export function rememberLibraryHref(href: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, href)
  } catch {
    // Sem storage (aba privada, bloqueado): volta para a aba do post.
  }
}

/** Volta do detalhe: a última tela de posts nesta aba do navegador, se for a do tipo do post; senão a aba do tipo. */
export function libraryReturnHref(kind: PostKind): string {
  let href: string | null = null
  try {
    href = sessionStorage.getItem(RETURN_KEY)
  } catch {
    href = null
  }
  const fallback = kindTabHref(kind)
  return href && href.startsWith(fallback.split('?')[0]!) ? href : fallback
}
