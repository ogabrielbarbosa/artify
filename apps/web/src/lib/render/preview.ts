'use client'

import type { BrowserRenderer } from '@repo/render/browser'
import type { Brand, ResolvedTemplate, SlideInput } from '@repo/render/hash'

/** O que a prévia usa do `@repo/render/browser` (injetável nos testes). */
export type PreviewRenderer = Pick<BrowserRenderer, 'prepare' | 'renderSlideSvgsAt' | 'fitSlides'>

/** Twemoji da mesma versão do `@repo/render` (15.0.0): o SVG do emoji é o mesmo do worker. */
const EMOJI_BASE = 'https://cdn.jsdelivr.net/npm/@twemoji/svg@15.0.0/'

let instance: Promise<PreviewRenderer> | null = null

/** Fontes de `/render/fonts/` e Twemoji do jsDelivr: o que o `@repo/render/browser` baixa. */
export const browserLoaders = {
  loadFont: async (file: string) => {
    const res = await fetch(`/render/fonts/${file}`)
    if (!res.ok) throw new Error(`fonte ${file}: ${res.status}`)
    return res.arrayBuffer()
  },
  loadEmoji: async (name: string) => {
    const res = await fetch(`${EMOJI_BASE}${name}.svg`).catch(() => null)
    return res?.ok ? new Uint8Array(await res.arrayBuffer()) : null
  },
}

/**
 * O desenho do worker, no navegador. Carregado por `import()` só quando a prévia
 * aparece: importado no topo, o SSR tentaria carregar o `hb.wasm` do harfbuzz no Node.
 * As TTF vêm de `/render/fonts/` (copiadas pelo `scripts/copy-render-assets.mjs`).
 */
export function getRenderer(): Promise<PreviewRenderer> {
  instance ??= import('@repo/render/browser').then(({ createBrowserRenderer }) => createBrowserRenderer(browserLoaders))
  return instance
}

/** O que muda o desenho de um slide: template, texto, posição, total e o CTA (só no último). Sem o `id`. */
export function slideKey(t: ResolvedTemplate, s: SlideInput, index: number, total: number, cta: string | null): string {
  const options = Object.fromEntries(Object.entries(t.options).sort(([a], [b]) => a.localeCompare(b)))
  return JSON.stringify([t.base, t.style.background, t.style.accent, t.style.font, options, s.title, s.body, index, total, index === total - 1 ? cta : null])
}

/** Identidade da marca para o cache (a foto entra pelo tamanho e pelas pontas). */
export function brandKey(b: Brand): string {
  const p = b.avatarPng
  return JSON.stringify([b.displayName, b.handle, b.isVerified, p ? [p.length, p[0], p[p.length - 1]] : null])
}

export const svgDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
