import { TIME_ZONE } from './format'
import type { PostSnapshotPoint } from './queries/posts'

/** Métricas oficiais do Instagram (C2): helpers puros sobre os snapshots do post. */

const spDay = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * Um ponto por dia de São Paulo: o oficial mais recente do dia, senão o Apify mais
 * recente (sem zigue-zague entre as fontes no gráfico). Ordem crescente.
 */
export function dailySnapshots(snapshots: PostSnapshotPoint[]): PostSnapshotPoint[] {
  const byDay = new Map<string, PostSnapshotPoint>()
  const sorted = [...snapshots].sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at))
  for (const s of sorted) {
    const day = spDay.format(Date.parse(s.captured_at))
    const cur = byDay.get(day)
    if (!cur || s.source === 'official' || cur.source !== 'official') byDay.set(day, s)
  }
  return [...byDay.values()]
}

/** O snapshot oficial mais recente, ou `null`. */
export function latestOfficial(snapshots: PostSnapshotPoint[]): PostSnapshotPoint | null {
  let best: PostSnapshotPoint | null = null
  for (const s of snapshots) {
    if (s.source !== 'official') continue
    if (!best || Date.parse(s.captured_at) > Date.parse(best.captured_at)) best = s
  }
  return best
}

const seconds = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
/** 7412 ms → "7,4 s". */
export const formatWatch = (ms: number) => `${seconds.format(Math.round(ms / 100) / 10)} s`
