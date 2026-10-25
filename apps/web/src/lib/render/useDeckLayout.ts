'use client'

import type { DeckInput, El, SlideWarning } from '@repo/render/layout'
import { useEffect, useRef, useState } from 'react'

export type LayoutRequest = { id: number; input: DeckInput; only?: number[] }
export type LayoutResponse = { id: number; els: El[]; warnings: SlideWarning[] } | { id: number; error: string }
type Result = { els: El[]; warnings: SlideWarning[] }

const loadFont = async (file: string) => {
  const res = await fetch(`/render/fonts/${file}`)
  if (!res.ok) throw new Error(`fonte ${file}: ${res.status}`)
  return res.arrayBuffer()
}

let seq = 0
let worker: Worker | null = null
let workerBroken = false
const pending = new Map<number, { resolve(r: Result): void; reject(e: Error): void }>()
let mainEngine: Promise<{ prepare(d: DeckInput['design']): Promise<void>; layout(i: DeckInput, only?: number[]): Result }> | null = null

/** Sem Worker (testes, navegador antigo) ou com ele quebrado: a mesma engine na thread da página. */
async function runHere(input: DeckInput, only?: number[]): Promise<Result> {
  mainEngine ??= import('@repo/render/layout').then(({ createLayoutEngine }) => createLayoutEngine({ loadFont }))
  const engine = await mainEngine
  await engine.prepare(input.design)
  return engine.layout(input, only)
}

function getWorker(): Worker | null {
  if (worker || workerBroken || typeof Worker === 'undefined') return worker
  try {
    worker = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    workerBroken = true
    return null
  }
  worker.onmessage = (e: MessageEvent<LayoutResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if ('error' in e.data) p.reject(new Error(e.data.error))
    else p.resolve({ els: e.data.els, warnings: e.data.warnings })
  }
  worker.onerror = () => {
    // Worker que não sobe (ex.: bundle quebrado): os pedidos em curso refazem aqui.
    workerBroken = true
    worker?.terminate()
    worker = null
    for (const p of pending.values()) p.reject(new Error('worker'))
    pending.clear()
  }
  return worker
}

function run(id: number, input: DeckInput, only?: number[]): Promise<Result> {
  const w = getWorker()
  if (!w) return runHere(input, only)
  return new Promise<Result>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ id, input, ...(only ? { only } : {}) } satisfies LayoutRequest)
  }).catch((err: unknown) => (workerBroken ? runHere(input, only) : Promise.reject(err)))
}

export type DeckLayoutState = { els: El[] | null; warnings: SlideWarning[]; ready: boolean; error: Error | null }

/** O que muda todos os slides de uma vez: com qualquer um diferente do último aplicado, a medida é completa. */
type Scope = Pick<DeckInput, 'design' | 'brand' | 'photos' | 'cta'> & { total: number }
const scopeOf = (i: DeckInput): Scope => ({ design: i.design, brand: i.brand, photos: i.photos, cta: i.cta, total: i.slides.length })
const sameScope = (a: Scope, b: Scope) =>
  a.design === b.design && a.brand === b.brand && a.photos === b.photos && a.cta === b.cta && a.total === b.total

/**
 * Árvores e avisos do carrossel, medidos no Worker. Mostra só a última resposta (pedido
 * mais novo). Com `only`, refaz só aqueles slides e mantém as árvores dos outros, mas só
 * quando é seguro: sem árvores aplicadas, com pedido completo ainda sem resposta ou com
 * visual/marca/fotos/CTA/total diferentes do último aplicado, o pedido sai completo; senão
 * leva a união dos slides ainda pendentes (a resposta mais nova cobre as descartadas).
 * `input` deve ser estável (memo) para não remedir a cada render.
 */
export function useDeckLayout(input: DeckInput | null, only?: number[]): DeckLayoutState {
  const [state, setState] = useState<DeckLayoutState>({ els: null, warnings: [], ready: false, error: null })
  const latest = useRef(0)
  /** Últimas árvores aplicadas e o escopo delas. */
  const applied = useRef<{ els: El[]; scope: Scope } | null>(null)
  /** Pedidos sem resposta aplicada: algum completo? e a união dos parciais. */
  const pendingFull = useRef(false)
  const pendingOnly = useRef(new Set<number>())
  const onlyKey = only ? only.join(',') : ''

  useEffect(() => {
    if (!input) return
    const id = ++seq
    latest.current = id
    const scope = scopeOf(input)
    const subset = onlyKey ? onlyKey.split(',').map(Number) : undefined
    const prev = applied.current
    let req: number[] | undefined
    if (subset && prev && !pendingFull.current && sameScope(prev.scope, scope)) {
      for (const i of subset) pendingOnly.current.add(i)
      req = [...pendingOnly.current].filter((i) => i >= 0 && i < scope.total).sort((a, b) => a - b)
    } else {
      pendingFull.current = true
    }

    run(id, input, req).then(
      (r) => {
        if (latest.current !== id) return
        const els = req && prev ? prev.els.map((old, i) => (req.includes(i) ? r.els[i] ?? old : old)) : r.els
        applied.current = { els, scope }
        pendingFull.current = false
        pendingOnly.current.clear()
        setState({ els, warnings: r.warnings, ready: true, error: null })
      },
      (err: unknown) => {
        if (latest.current !== id) return
        const error = err instanceof Error ? err : new Error(String(err))
        console.error('carrossel: medida falhou', error)
        // O próximo pedido sai completo: não se sabe o que a resposta perdida cobria.
        pendingFull.current = true
        setState((s) => ({ ...s, error }))
      },
    )
  }, [input, onlyKey])

  return state
}
