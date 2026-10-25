import type { Brand } from './hash.js'
import { toBase64 } from './base64.js'
import type { Run } from './text.js'
import { INSTAGRAM_VERIFIED_SVG } from './verified.js'

/** Elemento do satori (forma do React sem o React). */
export type El = { type: string; props: Record<string, unknown> & { children?: unknown; style?: Record<string, unknown> } }

export const W = 1080
export const H = 1350

export const el = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): El => ({
  type,
  props: { ...extra, style, ...(children === undefined ? {} : { children }) },
})

/** Linhas prontas: uma `div` por linha, `white-space: pre`, runs em `span`. */
export function textLines(
  lines: Run[][],
  o: { size: number; lineHeight: number; color: string; accent: string; weight: 400 | 700 },
): El[] {
  return lines.map((line) =>
    el(
      'div',
      { display: 'flex', whiteSpace: 'pre', height: o.size * o.lineHeight, fontSize: o.size, lineHeight: `${o.size * o.lineHeight}px` },
      line.length === 0
        ? ''
        : line.map((r) =>
            el('span', { fontWeight: r.bold ? 700 : o.weight, color: r.accent ? o.accent : o.color }, r.text),
          ),
    ),
  )
}

export function initials(name: string): string {
  const parts = name.replace(/^@/, '').split(/[\s._-]+/).filter(Boolean)
  return (parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

export function avatar(brand: Brand, size: number, p: { accent: string; onAccent: string }): El {
  const src = brand.avatarPng ? `data:image/png;base64,${toBase64(brand.avatarPng)}` : brand.avatarUrl
  if (src) return el('img', { width: size, height: size, borderRadius: size / 2 }, undefined, { src, width: size, height: size })
  return el(
    'div',
    {
      display: 'flex',
      width: size,
      height: size,
      borderRadius: size / 2,
      background: p.accent,
      color: p.onAccent,
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: Math.round(size * 0.4),
      fontWeight: 700,
    },
    initials(brand.displayName || brand.handle),
  )
}

const VERIFIED_SRC = 'data:image/svg+xml;base64,' + toBase64(new TextEncoder().encode(INSTAGRAM_VERIFIED_SVG))

/** Selo de verificado do Instagram: o SVG oficial, no azul dele, nunca a cor de destaque. */
export const verifiedBadge = (size: number): El => el('img', { width: size, height: size }, undefined, { src: VERIFIED_SRC, width: size, height: size })

export const handleOf = (h: string) => `@${h.replace(/^@/, '')}`
