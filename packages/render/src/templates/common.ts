import { ACCENTS, BACKGROUNDS, FONTS, type Brand, type CarouselStyle } from '../hash.js'
import { toBase64 } from '../base64.js'
import type { Run } from '../text.js'

/** Elemento do satori (forma do React sem o React). */
export type El = { type: string; props: Record<string, unknown> & { children?: unknown; style?: Record<string, unknown> } }

export const W = 1080
export const H = 1350

export const el = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): El => ({
  type,
  props: { ...extra, style, ...(children === undefined ? {} : { children }) },
})

export type Palette = { bg: string; text: string; muted: string; accent: string; onAccent: string; family: string; dark: boolean }
export function paletteOf(style: CarouselStyle): Palette {
  const bg = BACKGROUNDS[style.background]
  const ac = ACCENTS[style.accent]
  return { bg: bg.hex, text: bg.text, muted: bg.muted, accent: ac.hex, onAccent: ac.onAccent, family: FONTS[style.font].family, dark: bg.dark }
}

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

export function avatar(brand: Brand, size: number, p: Pick<Palette, 'accent' | 'onAccent'>): El {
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

const verified = (color: string) =>
  'data:image/svg+xml;base64,' +
  toBase64(
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${color}"/>` +
      '<path d="M7 12.5l3.2 3.2L17.5 8.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ),
  )

/** Selo de verificado; `color` é o destaque (padrão, o azul de hoje). */
export const verifiedBadge = (size: number, color = '#1D9BF0'): El =>
  el('img', { width: size, height: size }, undefined, { src: verified(color), width: size, height: size })

export const handleOf = (h: string) => `@${h.replace(/^@/, '')}`
