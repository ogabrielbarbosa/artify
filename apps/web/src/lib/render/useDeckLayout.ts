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

/**
 * Árvores e avisos do carrossel, medidos no Worker. Mostra só a última resposta (pedido
 * mais novo); com `only`, refaz só aqueles slides e mantém as árvores anteriores dos outros.
 * `input` deve ser estável (memo) para não remedir a cada render.
 */
export function useDeckLayout(input: DeckInput | null, only?: number[]): { els: El[] | null; warnings: SlideWarning[]; ready: boolean } {
  const [state, setState] = useState<{ els: El[] | null; warnings: SlideWarning[]; ready: boolean }>({ els: null, warnings: [], ready: false })
  const latest = useRef(0)
  const onlyKey = only ? only.join(',') : ''

  useEffect(() => {
    if (!input) return
    const id = ++seq
    latest.current = id
    const subset = onlyKey ? onlyKey.split(',').map(Number) : undefined
    run(id, input, subset).then(
      (r) => {
        if (latest.current !== id) return
        setState((prev) => {
          const els =
            subset && prev.els && prev.els.length === input.slides.length
              ? input.slides.map((_, i) => (subset.includes(i) ? r.els[i] : prev.els![i]) ?? r.els[i]!)
              : r.els
          return { els, warnings: r.warnings, ready: true }
        })
      },
      () => {},
    )
  }, [input, onlyKey])

  return state
}
