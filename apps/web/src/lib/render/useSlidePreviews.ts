'use client'

import type { Brand, ResolvedTemplate, SlideInput, SlideWarning } from '@repo/render/hash'
import { useEffect, useRef, useState } from 'react'
import { brandKey, getRenderer, slideKey, svgDataUri, type PreviewRenderer } from './preview'

const DEBOUNCE_MS = 150

/**
 * Prévia ao vivo dos slides (H): desenha no navegador com o mesmo código do
 * worker e redesenha só os slides cujo `slideKey` mudou. `svgs[i]` é um data
 * URI para `<img>`, ou `null` enquanto o slide não foi desenhado.
 */
export function useSlidePreviews(a: {
  template: ResolvedTemplate | undefined
  brand: Brand | undefined
  slides: SlideInput[]
  cta: string | null
  renderer?: PreviewRenderer
}): { svgs: (string | null)[]; warnings: SlideWarning[]; ready: boolean } {
  const cache = useRef(new Map<string, string>())
  const [state, setState] = useState<{ svgs: (string | null)[]; warnings: SlideWarning[]; ready: boolean }>({
    svgs: [],
    warnings: [],
    ready: false,
  })
  const { template, brand, slides, cta, renderer } = a
  const total = slides.length
  const bk = brand ? brandKey(brand) : ''
  const keys = template && brand ? slides.map((s, i) => `${bk}|${slideKey(template, s, i, total, cta)}`) : []
  const signature = keys.join('\n')

  useEffect(() => {
    if (!template || !brand) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const r = renderer ?? (await getRenderer())
      const input = { template, brand, slides, cta }
      const missing = keys.map((k, i) => (cache.current.has(k) ? -1 : i)).filter((i) => i >= 0)
      await r.prepare(input)
      const { svgs, warnings } = missing.length
        ? await r.renderSlideSvgsAt(input, missing)
        : { svgs: {} as Record<number, string>, warnings: r.fitSlides(input) }
      if (cancelled) return
      for (const i of missing) if (svgs[i]) cache.current.set(keys[i]!, svgDataUri(svgs[i]!))
      setState({ svgs: keys.map((k) => cache.current.get(k) ?? null), warnings, ready: true })
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `signature` resume template, marca, slides e CTA.
  }, [signature, renderer]) // eslint-disable-line react-hooks/exhaustive-deps

  return template && brand ? state : { svgs: [], warnings: [], ready: false }
}
