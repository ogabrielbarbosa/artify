'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DeckCard } from '@/lib/queries/carousel-deck'

export type TypeField = 'title' | 'body' | 'cta'
export type FieldChange = { slideId: string; field: TypeField; from: string; to: string }
export type TypeActive = { slideId: string; field: TypeField }

/** ~40 caracteres por segundo, no máximo 1,5 s por campo; um quadro a cada 50 ms. */
const CPS = 40
const MAX_MS = 1500
const FRAME_MS = 50

/**
 * Título/texto de cada slide e o CTA (no último slide) que mudaram de `prev` para `next`.
 * Slide novo conta como saindo do vazio. Foto e visual não entram (não se digitam).
 */
export function diffFields(prev: DeckCard, next: DeckCard): FieldChange[] {
  const before = new Map(prev.slides.map((s) => [s.id, s]))
  const out: FieldChange[] = []
  for (const s of next.slides) {
    const p = before.get(s.id)
    for (const field of ['title', 'body'] as const) {
      const from = p?.[field] ?? ''
      if (from !== s[field]) out.push({ slideId: s.id, field, from, to: s[field] })
    }
  }
  const last = next.slides.at(-1)
  const from = prev.cta ?? ''
  const to = next.cta ?? ''
  if (last && from !== to) out.push({ slideId: last.id, field: 'cta', from, to })
  return out
}

/** Tamanho do prefixo comum, sem partir um emoji (par substituto) ao meio. */
export function commonPrefix(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (i > 0 && i < b.length) {
    const c = b.charCodeAt(i - 1)
    if (c >= 0xd800 && c <= 0xdbff) i--
  }
  return i
}

type Job = {
  slideId: string
  field: TypeField
  /** O que aparece até chegar a vez dele. */
  from: string
  to: string
  /** O prefixo comum: aparece na hora (apagar é instantâneo). */
  head: string
  rest: string[]
  ms: number
  startedAt: number | null
  /** Texto do quadro atual. */
  text: string
}

const keyOf = (slideId: string, field: TypeField) => `${slideId}:${field}`

function job(slideId: string, field: TypeField, from: string, to: string): Job {
  const n = commonPrefix(from, to)
  const rest = Array.from(to.slice(n))
  return { slideId, field, from, to, head: to.slice(0, n), rest, ms: Math.min(MAX_MS, (rest.length * 1000) / CPS), startedAt: null, text: from }
}

function frame(j: Job, now: number): string {
  if (j.startedAt === null) return j.from
  const k = Math.min(j.rest.length, Math.floor((j.rest.length * (now - j.startedAt)) / (j.ms || 1)))
  return j.head + j.rest.slice(0, k).join('')
}

/**
 * Digitação do que chegou de fora (só na tela): `shown` devolve o texto parcial do campo
 * em animação (o que alimenta o layout); o dado de verdade continua no card e é o que se
 * salva. Um campo por vez, na ordem em que chegaram; mudança nova num campo que está
 * digitando recomeça do prefixo comum com o que já aparece.
 */
export function useTypewriter(): {
  shown(slideId: string, field: TypeField, actual: string): string
  start(changes: FieldChange[]): void
  active: TypeActive | null
} {
  const jobs = useRef<Job[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [snap, setSnap] = useState<{ texts: Map<string, { to: string; text: string }>; active: TypeActive | null }>({ texts: new Map(), active: null })

  const pump = useCallback(function step() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const now = Date.now()
    const list = jobs.current
    while (list.length) {
      const h = list[0]!
      if (h.startedAt === null) h.startedAt = now
      if (now - h.startedAt >= h.ms) {
        list.shift()
        continue
      }
      break
    }
    const texts = new Map<string, { to: string; text: string }>()
    for (const j of list) {
      j.text = frame(j, now)
      texts.set(keyOf(j.slideId, j.field), { to: j.to, text: j.text })
    }
    const h = list[0]
    setSnap({ texts, active: h ? { slideId: h.slideId, field: h.field } : null })
    if (list.length) timer.current = setTimeout(step, FRAME_MS)
  }, [])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const start = useCallback(
    (changes: FieldChange[]) => {
      const now = Date.now()
      const list = jobs.current
      for (const c of changes) {
        const i = list.findIndex((j) => j.slideId === c.slideId && j.field === c.field)
        if (i < 0) {
          list.push(job(c.slideId, c.field, c.from, c.to))
          continue
        }
        const old = list[i]!
        if (old.startedAt === null) {
          list[i] = job(c.slideId, c.field, old.from, c.to)
        } else {
          // Já digitando: recomeça do que está na tela.
          const j = job(c.slideId, c.field, frame(old, now), c.to)
          j.startedAt = now
          list[i] = j
        }
      }
      // Nada a escrever (só apagou): vai direto para o texto novo.
      jobs.current = list.filter((j) => j.rest.length > 0)
      pump()
    },
    [pump],
  )

  const shown = useCallback(
    (slideId: string, field: TypeField, actual: string) => {
      const t = snap.texts.get(keyOf(slideId, field))
      // O campo mudou de novo por outro caminho: vale o dado.
      return t && t.to === actual ? t.text : actual
    },
    [snap],
  )

  return { shown, start, active: snap.active }
}
