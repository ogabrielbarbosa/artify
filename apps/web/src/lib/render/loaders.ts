'use client'

/** Twemoji da mesma versão do `@repo/render` (15.0.0): o SVG do emoji é o mesmo do worker. */
const EMOJI_BASE = 'https://cdn.jsdelivr.net/npm/@twemoji/svg@15.0.0/'

/**
 * O que o `@repo/render/browser` baixa no "Ver como vai sair": fontes de `/render/fonts/`
 * (copiadas pelo `scripts/copy-render-assets.mjs`) e Twemoji do jsDelivr.
 */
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

export const svgDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
