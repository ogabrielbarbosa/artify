import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/**
 * Page Header: H72, borda inferior, p 0/32, título display 24/500 + slot de ações à direita.
 * No celular o título vai a 26 sem borda e as ações quebram para baixo.
 * Fixo no topo do `main` (o contêiner que rola), com o fundo da página por baixo.
 */
export function PageHeader({ title, actions, className }: { title: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header
      className={cn(
        'sticky top-0 z-20 flex flex-col gap-3 bg-bg px-4 pt-5 pb-2 md:min-h-18 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-4 md:border-b md:border-border md:px-8 md:py-3',
        className,
      )}
    >
      <h1 className="font-display text-[26px] leading-8 font-medium tracking-[-0.5px] text-text-primary md:text-h2">{title}</h1>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 md:gap-3">{actions}</div>}
    </header>
  )
}
