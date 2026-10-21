'use client'

import type { ReactNode } from 'react'

/** Cabeçalho de seção de Conexões: título 18 display + descrição 13 muted, ações à direita. */
export function SectionHeader({
  id,
  title,
  description,
  actions,
}: {
  id: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={id} className="font-display text-[18px] leading-6 font-medium text-text-primary">
          {title}
        </h2>
        <p className="text-sm text-text-secondary">{description}</p>
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Lista em card r 12 com divisórias (Só posts analisados). */
export function ListCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
      {children}
    </ul>
  )
}
