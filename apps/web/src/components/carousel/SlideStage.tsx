'use client'

import type { SlideWarning } from '@repo/render/hash'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Skeleton } from '@/components/ui'

export const WARNING_PT: Record<string, string> = {
  title_truncated: 'o título não cabe: encurte o título',
  body_truncated: 'o texto não cabe: encurte o texto',
  cta_truncated: 'o CTA não cabe: encurte o CTA',
  unsupported_chars: 'há caracteres que a fonte não desenha (saem do slide)',
}

/** O slide selecionado em tamanho grande (4:5), com ← → e os avisos de corte dele. */
export function SlideStage({
  index,
  total,
  svg,
  warnings,
  onPrev,
  onNext,
}: {
  index: number
  total: number
  svg: string | null
  warnings: SlideWarning[]
  onPrev: () => void
  onNext: () => void
}) {
  const mine = warnings.filter((w) => w.slide === index + 1)
  return (
    <div className="flex flex-col items-center gap-3">
      {mine.length > 0 && (
        <ul className="w-full max-w-md">
          {mine.map((w) => (
            <li key={w.code} className="text-caption text-warning">
              Slide {w.slide}: {WARNING_PT[w.code] ?? w.code}
            </li>
          ))}
        </ul>
      )}
      <div className="flex w-full items-center justify-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Slide anterior" disabled={index <= 0} onClick={onPrev}>
          <ChevronLeft aria-hidden />
        </Button>
        <div className="aspect-[4/5] w-full max-w-md overflow-hidden rounded-md border border-border bg-muted shadow-sm">
          {svg ? <img src={svg} alt={`Prévia do slide ${index + 1}`} className="size-full" /> : <Skeleton className="size-full" />}
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Próximo slide" disabled={index >= total - 1} onClick={onNext}>
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <span className="text-caption text-text-tertiary">{total ? `${index + 1}/${total}` : 'Sem slides'}</span>
    </div>
  )
}
