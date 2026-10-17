import { useSearchParams } from 'next/navigation'
import { useMemo } from 'react'
import type { Database } from './database.types'
import { LABELS } from './labels'
import { useAccounts } from './queries/connections'
import { useWorkspace } from './workspace'

/** Rede social de uma conta ou post: o enum do banco. */
export type Platform = Database['public']['Enums']['platform']
/** Filtro global de rede; `null` = Todas. */
export type PlatformFilter = Platform | null

export const PLATFORM_PARAM = 'rede'
export const PLATFORMS: readonly Platform[] = ['instagram', 'linkedin']
export const PLATFORM_LABEL: Record<Platform, string> = LABELS.platform

/** Métrica do score do outlier: views no Instagram, engajamento no LinkedIn (`post_with_score.score_metric`). */
export type ScoreMetric = 'views' | 'engagement'
export const scoreMetricOf = (p: PlatformFilter): ScoreMetric => (p === 'linkedin' ? 'engagement' : 'views')

type ParamsLike = URLSearchParams | Record<string, string | string[] | undefined>

/** `?rede=` → rede; ausente ou desconhecido → `null` (Todas). */
export function readPlatform(params: ParamsLike): PlatformFilter {
  const raw = params instanceof URLSearchParams ? params.get(PLATFORM_PARAM) : params[PLATFORM_PARAM]
  const value = Array.isArray(raw) ? raw[0] : raw
  return PLATFORMS.find((p) => p === value) ?? null
}

/** Põe (ou tira, com `null`) `?rede=` num href, mantendo o resto da query e o hash. `rede` vem primeiro. */
export function withPlatform(href: string, p: PlatformFilter): string {
  const hashAt = href.indexOf('#')
  const hash = hashAt === -1 ? '' : href.slice(hashAt)
  const rest = hashAt === -1 ? href : href.slice(0, hashAt)
  const queryAt = rest.indexOf('?')
  const path = queryAt === -1 ? rest : rest.slice(0, queryAt)
  const params = new URLSearchParams(queryAt === -1 ? '' : rest.slice(queryAt + 1))
  params.delete(PLATFORM_PARAM)
  const next = new URLSearchParams()
  if (p) next.set(PLATFORM_PARAM, p)
  params.forEach((v, k) => next.append(k, v))
  const qs = next.toString()
  return `${path}${qs ? `?${qs}` : ''}${hash}`
}

/** Filtro de rede da URL atual. */
export function usePlatformFilter(): PlatformFilter {
  const params = useSearchParams()
  return readPlatform(params)
}

/** Redes com ao menos uma conta own ou rival na company. */
export function usePlatforms(): { data: Platform[] | undefined } {
  const { companyId } = useWorkspace()
  const accounts = useAccounts(companyId)
  const data = useMemo(() => {
    if (!accounts.data) return undefined
    const present = new Set(accounts.data.filter((a) => a.kind !== 'reference').map((a) => a.platform))
    return PLATFORMS.filter((p) => present.has(p))
  }, [accounts.data])
  return { data }
}

/** Rede de um post/linha (dados antigos sem `platform` são do Instagram). */
export const platformOf = (row: { platform?: Platform | null }): Platform => row.platform ?? 'instagram'

/** Como a conta aparece na tela: `@usuario` no Instagram, `in/identificador` no LinkedIn. */
export function accountLabel(a: { platform: Platform; handle: string }): string {
  return a.platform === 'linkedin' ? `in/${a.handle}` : `@${a.handle}`
}

/** Link público do perfil na rede. */
export function profileUrl(a: { platform: Platform; handle: string }): string {
  return a.platform === 'linkedin'
    ? `https://www.linkedin.com/in/${encodeURIComponent(a.handle)}/`
    : `https://www.instagram.com/${encodeURIComponent(a.handle)}/`
}

/** O que mandar em `POST /v1/accounts` para (re)cadastrar uma conta já salva. */
export function profileInput(a: { platform: Platform; handle: string }): string {
  return a.platform === 'linkedin' ? `linkedin.com/in/${a.handle}` : a.handle
}
