import { act, renderHook, waitFor } from '@testing-library/react'
import type { RenderInput, ResolvedTemplate } from '@repo/render/hash'
import { describe, expect, it, vi } from 'vitest'
import { slideKey, type PreviewRenderer } from '@/lib/render/preview'
import { useSlidePreviews } from '@/lib/render/useSlidePreviews'

const T: ResolvedTemplate = { base: 'classico', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {} }
const brand = { displayName: 'Gabriel', handle: 'ogabarbosa', avatarPng: null, isVerified: false }

describe('slideKey', () => {
  const s = { id: 's_aaaaaaaa', title: 'Capa', body: 'x' }
  const k = slideKey(T, s, 0, 3, null)
  it('muda com texto, posição, total, CTA (no último) e template', () => {
    expect(slideKey(T, { ...s, title: 'Outra' }, 0, 3, null)).not.toBe(k)
    expect(slideKey(T, s, 1, 3, null)).not.toBe(k)
    expect(slideKey(T, s, 0, 4, null)).not.toBe(k)
    expect(slideKey({ ...T, base: 'tweet' }, s, 0, 3, null)).not.toBe(k)
    expect(slideKey({ ...T, options: { show_brand: false } }, s, 0, 3, null)).not.toBe(k)
    expect(slideKey(T, s, 2, 3, 'Comenta')).not.toBe(slideKey(T, s, 2, 3, null))
  })
  it('não muda com o id nem com o CTA fora do último slide', () => {
    expect(slideKey(T, { ...s, id: 's_bbbbbbbb' }, 0, 3, null)).toBe(k)
    expect(slideKey(T, s, 0, 3, 'Comenta')).toBe(k)
  })
})

function fakeRenderer() {
  const drawn: string[] = []
  const r: PreviewRenderer = {
    prepare: vi.fn(async () => {}),
    renderSlideSvgsAt: vi.fn(async (input: RenderInput, indices: number[]) => {
      const svgs: Record<number, string> = {}
      for (const i of indices) {
        drawn.push(input.slides[i]!.title)
        svgs[i] = `<svg>${input.slides[i]!.title}</svg>`
      }
      return { svgs, warnings: [] }
    }),
    fitSlides: vi.fn(() => []),
  }
  return { r, drawn }
}

describe('useSlidePreviews', () => {
  it('desenha todos na primeira vez e depois só o slide que mudou', async () => {
    const { r, drawn } = fakeRenderer()
    const slides = [
      { id: 's_1', title: 'A', body: '' },
      { id: 's_2', title: 'B', body: '' },
    ]
    const { result, rerender } = renderHook((p: { slides: typeof slides }) => useSlidePreviews({ template: T, brand, slides: p.slides, cta: null, renderer: r }), {
      initialProps: { slides },
    })
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(drawn.sort()).toEqual(['A', 'B'])
    expect(result.current.svgs[0]).toContain(encodeURIComponent('<svg>A</svg>'))
    drawn.length = 0
    act(() => rerender({ slides: [slides[0]!, { id: 's_2', title: 'B2', body: '' }] }))
    await waitFor(() => expect(result.current.svgs[1]).toContain(encodeURIComponent('<svg>B2</svg>')))
    expect(drawn).toEqual(['B2'])
  })

  it('sem template ou marca não desenha', () => {
    const { r } = fakeRenderer()
    const { result } = renderHook(() => useSlidePreviews({ template: undefined, brand, slides: [], cta: null, renderer: r }))
    expect(result.current.ready).toBe(false)
    expect(r.renderSlideSvgsAt).not.toHaveBeenCalled()
  })
})
