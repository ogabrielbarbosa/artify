import { ImageResponse } from 'next/og'
import { GLYPH } from '@/components/shell/Logo'

/** Cores do logo: quadrado `--color-brand` e o glifo `--color-brand-foreground`. */
const BRAND = '#e4ff57'
const GLYPH_COLOR = '#0b0d02'
const RATIO = 537.93 / 476.924

/**
 * Ícone do app em PNG (favicon, Apple e manifest), desenhado do glifo do `Logo`. `maskable`: sem
 * cantos e o glifo dentro da zona segura (o sistema recorta em círculo ou squircle).
 */
export function brandIcon(size: number, { maskable = false, rounded = false } = {}): ImageResponse {
  const glyphW = Math.round(size * (maskable ? 0.4 : 0.5))
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: BRAND,
          borderRadius: rounded ? Math.round(size * 0.16) : 0,
        }}
      >
        <svg width={glyphW} height={Math.round(glyphW * RATIO)} viewBox="0 0 476.924 537.93" fill={GLYPH_COLOR}>
          <path d={GLYPH} fillRule="evenodd" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  )
}
