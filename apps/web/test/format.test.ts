import { describe, expect, it } from 'vitest'
import {
  formatCompact,
  fromSaoPauloLocal,
  toSaoPauloLocal,
  formatDateTime,
  formatDay,
  formatDayTime,
  formatDuration,
  formatElapsed,
  formatMultiplier,
  formatRelative,
  mediaKind,
  nullMetricHint,
} from '../src/lib/format'

describe('formatCompact', () => {
  it('nulo vira travessão, nunca 0', () => {
    expect(formatCompact(null)).toBe('—')
  })
  it('números pequenos com separador de milhar', () => {
    expect(formatCompact(0)).toBe('0')
    expect(formatCompact(999)).toBe('999')
    expect(formatCompact(1234)).toBe('1.234')
  })
  it('mil e mi com vírgula', () => {
    expect(formatCompact(12345)).toBe('12,3 mil')
    expect(formatCompact(1234567)).toBe('1,2 mi')
  })
})

describe('formatMultiplier', () => {
  it('uma casa com vírgula e ×', () => {
    expect(formatMultiplier(5.23)).toBe('5,2×')
    expect(formatMultiplier(1)).toBe('1,0×')
  })
})

describe('formatRelative', () => {
  const now = new Date('2026-10-14T15:00:00Z')
  it('menos de 1 min → agora', () => {
    expect(formatRelative('2026-10-14T14:59:30Z', now)).toBe('agora')
  })
  it('minutos, horas e dias', () => {
    expect(formatRelative('2026-10-14T14:55:00Z', now)).toBe('há 5 min')
    expect(formatRelative('2026-10-14T12:00:00Z', now)).toBe('há 3 h')
    expect(formatRelative('2026-10-12T15:00:00Z', now)).toBe('há 2 d')
    expect(formatRelative(new Date('2026-10-07T15:00:00Z'), now)).toBe('há 7 d')
  })
  it('depois de 7 dias vira a data', () => {
    expect(formatRelative('2026-10-01T12:00:00Z', now)).toBe('1 out')
  })
})

describe('formatDay', () => {
  const now = new Date('2026-10-14T12:00:00Z')
  it('sem ano no ano corrente', () => {
    expect(formatDay('2026-10-01T12:00:00Z', now)).toBe('1 out')
  })
  it('com ano fora do ano corrente', () => {
    expect(formatDay('2025-10-12T12:00:00Z', now)).toBe('12 out 2025')
  })
  it('usa o fuso de SP', () => {
    // 02:30 UTC do dia 1º ainda é dia 30 de setembro em SP
    expect(formatDay('2026-10-01T02:30:00Z', now)).toBe('30 set')
  })
})

describe('formatDateTime', () => {
  const now = new Date('2026-10-14T15:00:00Z')
  it('dia e hora no fuso de SP', () => {
    expect(formatDateTime('2026-10-14T02:30:00Z', now)).toBe('13 out, 23:30')
  })
  it('com ano fora do ano corrente', () => {
    expect(formatDateTime('2025-03-07T12:05:00Z', now)).toBe('7 mar 2025, 09:05')
  })
})

describe('formatDuration', () => {
  it('m:ss', () => {
    expect(formatDuration(75)).toBe('1:15')
    expect(formatDuration(5)).toBe('0:05')
    expect(formatDuration(600)).toBe('10:00')
  })
  it('nulo vira travessão', () => {
    expect(formatDuration(null)).toBe('—')
  })
})

describe('nullMetricHint', () => {
  it('curtidas ocultas; o resto não disponível', () => {
    expect(nullMetricHint('likes')).toBe('Curtidas ocultas pela conta')
    expect(nullMetricHint('shares')).toBe('Não disponível')
    expect(nullMetricHint('views')).toBe('Não disponível')
    expect(nullMetricHint('comments')).toBe('Não disponível')
  })
})

describe('formatDayTime', () => {
  const now = new Date('2026-10-15T15:00:00Z') // 12:00 em SP
  it('hoje e ontem com a hora (SP)', () => {
    expect(formatDayTime('2026-10-15T13:42:00Z', now)).toBe('hoje, 10:42')
    expect(formatDayTime('2026-10-15T03:00:00Z', now)).toBe('hoje, 00:00')
    expect(formatDayTime('2026-10-15T02:59:00Z', now)).toBe('ontem, 23:59')
    expect(formatDayTime('2026-10-14T07:00:00Z', now)).toBe('ontem, 04:00')
  })
  it('antes disso, só o dia', () => {
    expect(formatDayTime('2026-10-12T13:00:00Z', now)).toBe('12 out')
  })
})

describe('formatElapsed', () => {
  it('segundos, minutos e horas', () => {
    expect(formatElapsed(12)).toBe('12 s')
    expect(formatElapsed(48.4)).toBe('48 s')
    expect(formatElapsed(180)).toBe('3 min')
    expect(formatElapsed(3600)).toBe('1 h')
    expect(formatElapsed(3900)).toBe('1 h 5 min')
  })
  it('nulo vira travessão', () => {
    expect(formatElapsed(null)).toBe('—')
  })
})

describe('mediaKind', () => {
  it('mesma tabela do SQL (post_media_kind)', () => {
    expect(mediaKind('instagram', 'reel')).toBe('video')
    expect(mediaKind('instagram', 'carousel')).toBe('slides')
    expect(mediaKind('instagram', 'image')).toBe('slides')
    expect(mediaKind('linkedin', 'video')).toBe('video')
    expect(mediaKind('linkedin', 'document')).toBe('slides')
    expect(mediaKind('linkedin', 'image')).toBe('slides')
    expect(mediaKind('linkedin', 'text')).toBe('text')
  })
})

describe('toSaoPauloLocal / fromSaoPauloLocal', () => {
  it('mostra o horário de São Paulo e grava com o fuso −03:00', () => {
    expect(toSaoPauloLocal('2026-10-27T21:00:00.000Z')).toBe('2026-10-27T18:00')
    expect(toSaoPauloLocal(null)).toBe('')
    expect(fromSaoPauloLocal('2026-10-27T18:00')).toBe('2026-10-27T18:00:00-03:00')
  })
})
