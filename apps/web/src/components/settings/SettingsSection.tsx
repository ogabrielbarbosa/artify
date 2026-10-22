import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Seção de Configurações em 2 colunas: intro (280) | campos (até 616), borda embaixo. */
export function SettingsSection({
  id,
  title,
  description,
  children,
  className,
}: {
  /** Âncora da seção (ex.: `/configuracoes#meu-negocio`). */
  id?: string
  title: string
  description: string
  children: ReactNode
  className?: string
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className={cn(
        'grid gap-5 border-b border-border py-8 last:border-b-0 md:grid-cols-[280px_minmax(0,616px)] md:gap-16',
        className,
      )}
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-[18px] leading-6 font-medium text-text-primary">{title}</h2>
        <p className="text-sm text-text-secondary">{description}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
    </section>
  )
}
