/** Seletor de período (Dashboard, Biblioteca). Datas do personalizado em `YYYY-MM-DD`. */
export type PeriodValue = { preset: '7d' | '30d' | '90d' } | { preset: 'custom'; from: string; to: string }

const DAY_MS = 24 * 60 * 60 * 1000
const PRESET_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const

// America/Sao_Paulo não tem horário de verão desde 2019: o offset é fixo.
const SAO_PAULO_OFFSET = '-03:00'
const startOfDaySP = (day: string) => new Date(`${day}T00:00:00${SAO_PAULO_OFFSET}`)

/**
 * Intervalo `[from, to)`. Presets terminam agora e voltam N dias; o personalizado vai do início
 * do dia "de" até o fim do dia "até" (início do dia seguinte), no fuso de São Paulo.
 */
export function periodRange(p: PeriodValue, now: Date = new Date()): { from: Date; to: Date } {
  if (p.preset === 'custom') {
    return { from: startOfDaySP(p.from), to: new Date(startOfDaySP(p.to).getTime() + DAY_MS) }
  }
  return { from: new Date(now.getTime() - PRESET_DAYS[p.preset] * DAY_MS), to: new Date(now.getTime()) }
}

export const DEFAULT_PERIOD: PeriodValue = { preset: '30d' }
