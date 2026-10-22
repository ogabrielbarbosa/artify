/** Formatação de números e datas da interface: pt-BR, fuso sempre America/Sao_Paulo. */

import type { PostFormat } from './labels'
import type { Platform } from './platform'

export const TIME_ZONE = 'America/Sao_Paulo'
const NULL_TEXT = '—'
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const fixedOneDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const spParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function toDate(d: Date | string): Date {
  return typeof d === 'string' ? new Date(d) : d
}

/** Data/hora de parede em São Paulo. */
function inSaoPaulo(d: Date) {
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(spParts.formatToParts(d).find((p) => p.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') }
}

/** null → '—'; 1234 → '1.234'; 12345 → '12,3 mil'; 1234567 → '1,2 mi'. Nunca mostra 0 no lugar de nulo. */
export function formatCompact(n: number | null): string {
  if (n === null || Number.isNaN(n)) return NULL_TEXT
  const abs = Math.abs(n)
  // Arredonda antes de escolher a unidade: 999.950 vira '1 mi', não '1.000 mil'.
  if (abs >= 1_000_000 || Math.round(abs / 100) / 10 >= 1000) return `${oneDecimal.format(n / 1_000_000)} mi`
  if (abs >= 10_000) return `${oneDecimal.format(n / 1_000)} mil`
  return integer.format(n)
}

/** 5.23 → '5,2×' */
export function formatMultiplier(x: number): string {
  return `${fixedOneDecimal.format(x)}×`
}

/** '12 out' no ano corrente (em SP); '12 out 2025' fora dele. */
export function formatDay(d: Date | string, now: Date = new Date()): string {
  const p = inSaoPaulo(toDate(d))
  const label = `${p.day} ${MONTHS[p.month - 1]}`
  return p.year === inSaoPaulo(now).year ? label : `${label} ${p.year}`
}

/** 'agora', 'há 5 min', 'há 3 h', 'há 2 d' (até 7 d); depois `formatDay`. */
export function formatRelative(d: Date | string, now: Date = new Date()): string {
  const date = toDate(d)
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000)
  if (seconds < 60) return 'agora'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  if (days <= 7) return `há ${days} d`
  return formatDay(date, now)
}

/** '12 out, 14:30' no fuso de SP; fora do ano corrente, '12 out 2025, 14:30'. */
export function formatDateTime(d: Date | string, now: Date = new Date()): string {
  const date = toDate(d)
  const p = inSaoPaulo(date)
  const hh = String(p.hour).padStart(2, '0')
  const mm = String(p.minute).padStart(2, '0')
  return `${formatDay(date, now)}, ${hh}:${mm}`
}

/** 75 → '1:15'; 3725 → '1:02:05'; null → '—'. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return NULL_TEXT
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Que tipo de mídia o post tem: decide os blocos da análise. Mesma tabela do SQL (`post_media_kind`). */
export type MediaKind = 'video' | 'slides' | 'text'
export function mediaKind(_platform: Platform, format: PostFormat): MediaKind {
  if (format === 'reel' || format === 'video') return 'video'
  if (format === 'carousel' || format === 'image' || format === 'document') return 'slides'
  return 'text'
}

export type Metric = 'views' | 'likes' | 'comments' | 'shares'

/** Dica do '—' de uma métrica nula. */
export function nullMetricHint(metric: Metric): string {
  return metric === 'likes' ? 'Curtidas ocultas pela conta' : 'Não disponível'
}

/** 'hoje, 10:42' / 'ontem, 04:00' (dias de SP); antes disso, `formatDay` ('12 out'). */
export function formatDayTime(d: Date | string, now: Date = new Date()): string {
  const date = toDate(d)
  const p = inSaoPaulo(date)
  const today = inSaoPaulo(now)
  // Diferença em dias de calendário de SP (as datas de parede viram UTC só para subtrair).
  const days = Math.round(
    (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(p.year, p.month - 1, p.day)) / 86_400_000,
  )
  const time = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
  if (days === 0) return `hoje, ${time}`
  if (days === 1) return `ontem, ${time}`
  return formatDay(date, now)
}

/** Duração legível: '12 s', '3 min', '1 h', '1 h 5 min'; null → '—'. */
export function formatElapsed(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return NULL_TEXT
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total} s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} h ${m} min` : `${h} h`
}

/** ISO → valor de `<input type="datetime-local">` no horário de São Paulo (`2026-10-27T18:00`); vazio sem data. */
export function toSaoPauloLocal(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** Valor de `datetime-local` lido como horário de São Paulo (UTC−3, sem horário de verão) → ISO com fuso. */
export function fromSaoPauloLocal(local: string): string {
  return `${local.slice(0, 16)}:00-03:00`
}
