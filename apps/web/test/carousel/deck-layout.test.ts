import { act, renderHook, waitFor } from '@testing-library/react'
import { DEFAULT_DESIGN, type CarouselDesign, type DeckInput } from '@repo/render/hash'
import type { El } from '@repo/render/layout'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** Engine falsa (thread principal, sem Worker no jsdom): cada `prepare` espera a vez do teste. */
const eng = vi.hoisted(() => ({
  calls: [] as { release(): void; fail(e: Error): void }[],
}))
vi.mock('@repo/render/layout', () => ({
  createLayoutEngine: () => {
    return {
      prepare: () =>
        new Promise<void>((resolve, reject) => {
          eng.calls.push({ release: resolve, fail: reject })
        }),
      layout: (input: DeckInput, only?: number[]) => {
        const els: El[] = []
        input.slides.forEach((s, i) => {
          if (!only || only.includes(i)) els[i] = { type: 'div', props: { bg: input.design.background, title: s.title } }
        })
        return { els, warnings: [] }
      },
    }
  },
}))

import { useDeckLayout } from '../../src/lib/render/useDeckLayout'

const design = (background: string): CarouselDesign => ({ ...DEFAULT_DESIGN, background })
const deck = (d: CarouselDesign, titles: string[]): DeckInput => ({ design: d, slides: titles.map((title) => ({ title, body: '' })), cta: null })
const look = (els: El[] | null) => els?.map((e) => `${e.props.bg}:${e.props.title}`)
const flush = () => act(async () => {})

afterEach(() => {
  eng.calls.length = 0
})

describe('useDeckLayout — pedidos parciais', () => {
  it('parcial depois de completo pendente sai completo (não fica slide com o visual velho)', async () => {
    const A = design('#AAAAAA')
    const B = design('#BBBBBB')
    const { result, rerender } = renderHook(({ input, only }: { input: DeckInput; only?: number[] }) => useDeckLayout(input, only), {
      initialProps: { input: deck(A, ['a', 'b', 'c']) } as { input: DeckInput; only?: number[] },
    })
    await waitFor(() => expect(eng.calls).toHaveLength(1))
    await act(async () => eng.calls[0]!.release())
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(look(result.current.els)).toEqual(['#AAAAAA:a', '#AAAAAA:b', '#AAAAAA:c'])

    // Visual muda (completo, em curso) e logo o slide 3 muda (parcial).
    rerender({ input: deck(B, ['a', 'b', 'c']) })
    await waitFor(() => expect(eng.calls).toHaveLength(2))
    rerender({ input: deck(B, ['a', 'b', 'C']), only: [2] })
    await waitFor(() => expect(eng.calls).toHaveLength(3))
    await act(async () => {
      eng.calls[1]!.release()
      eng.calls[2]!.release()
    })
    await flush()
    expect(look(result.current.els)).toEqual(['#BBBBBB:a', '#BBBBBB:b', '#BBBBBB:C'])
  })

  it('parciais seguidos levam a união dos slides pendentes', async () => {
    const A = design('#AAAAAA')
    const { result, rerender } = renderHook(({ input, only }: { input: DeckInput; only?: number[] }) => useDeckLayout(input, only), {
      initialProps: { input: deck(A, ['a', 'b', 'c']) } as { input: DeckInput; only?: number[] },
    })
    await waitFor(() => expect(eng.calls).toHaveLength(1))
    await act(async () => eng.calls[0]!.release())
    await waitFor(() => expect(result.current.ready).toBe(true))

    rerender({ input: deck(A, ['A', 'b', 'c']), only: [0] })
    await waitFor(() => expect(eng.calls).toHaveLength(2))
    rerender({ input: deck(A, ['A', 'B', 'c']), only: [1] })
    await waitFor(() => expect(eng.calls).toHaveLength(3))
    await act(async () => {
      eng.calls[1]!.release()
      eng.calls[2]!.release()
    })
    await flush()
    // A resposta do slide 1 foi descartada; a mais nova refez 0 e 1.
    expect(look(result.current.els)).toEqual(['#AAAAAA:A', '#AAAAAA:B', '#AAAAAA:c'])
  })

  it('parcial sem árvores aplicadas sai completo (nada de array esburacado)', async () => {
    const A = design('#AAAAAA')
    const { result } = renderHook(() => useDeckLayout(deck(A, ['a', 'b']), [1]))
    await waitFor(() => expect(eng.calls).toHaveLength(1))
    await act(async () => eng.calls[0]!.release())
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(look(result.current.els)).toEqual(['#AAAAAA:a', '#AAAAAA:b'])
  })

  it('falha expõe `error` (e não fica carregando calado)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useDeckLayout(deck(design('#AAAAAA'), ['a'])))
    await waitFor(() => expect(eng.calls).toHaveLength(1))
    await act(async () => eng.calls[0]!.fail(new Error('fonte inter-400.ttf: 404')))
    await waitFor(() => expect(result.current.error?.message).toBe('fonte inter-400.ttf: 404'))
    expect(result.current.ready).toBe(false)
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})
