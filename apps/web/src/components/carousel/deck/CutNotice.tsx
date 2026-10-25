import type { SlideWarning } from '@repo/render/hash'
import { Scissors } from 'lucide-react'
import type { DeckField } from './elToReact'

const CUT: Partial<Record<SlideWarning['code'], DeckField>> = {
  title_truncated: 'title',
  body_truncated: 'body',
  cta_truncated: 'cta',
}

/** Campos cortados do slide (1 = primeiro) e quantos caracteres sobram, somados. */
export function cutOf(warnings: SlideWarning[], slide: number): { fields: DeckField[]; chars: number } {
  const fields: DeckField[] = []
  let chars = 0
  for (const w of warnings) {
    const f = w.slide === slide ? CUT[w.code] : undefined
    if (!f) continue
    fields.push(f)
    chars += w.overflow_chars ?? 0
  }
  return { fields, chars }
}

/** Cartão do Palco quando o texto não coube nem no menor tamanho (nICcG). */
export function CutNotice({ chars }: { chars: number }) {
  return (
    <div
      role="status"
      className="flex w-[min(100%-32px,var(--slide-w,456px))] items-start gap-3 rounded-sm border border-warning/40 bg-warning-muted px-3.5 py-2.5"
    >
      <Scissors aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-medium text-warning">
          {chars > 0 ? `Texto cortado: encurte ~${chars} caracteres` : 'Texto cortado: encurte o texto'}
        </p>
        <p className="text-caption text-text-secondary-fg">A fonte já está no mínimo. O que passa da linha não sai na imagem.</p>
      </div>
    </div>
  )
}
