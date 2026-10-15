import { describe, expect, it } from 'vitest'
import {
  formatCompact,
  formatDateTime,
  formatDay,
  formatDuration,
  formatMultiplier,
  formatRelative,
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
  it('dia e hora no fuso de SP', () => {
    expect(formatDateTime('2026-10-14T02:30:00Z')).toBe('13 out, 23:30')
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
