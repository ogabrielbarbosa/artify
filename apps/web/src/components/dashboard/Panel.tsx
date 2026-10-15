import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { PeriodValue } from '@/lib/period'

/** Painel do Dashboard: f card, r 20, p 24; título 15/500 + descrição 12 muted + slot à direita. */
export function Panel({
  title,
  description,
  aside,
  className,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col gap-5 rounded-lg border border-border bg-surface p-5 md:p-6', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={id} className="text-body-lg font-medium text-text-primary">
            {title}
          </h2>
          {description && <p className="text-caption text-text-secondary">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** Seção solta (Top posts, Outliers): título display 18 + descrição + link "Ver todos". */
export function Section({
  title,
  description,
  href,
  linkLabel = 'Ver todos',
  children,
}: {
  title: ReactNode
  description?: ReactNode
  href?: string
  linkLabel?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={id} className="font-display text-section font-medium text-text-primary">
            {title}
          </h2>
          {description && <p className="hidden text-caption text-text-secondary md:block">{description}</p>}
        </div>
        {href && <SeeAll href={href} label={linkLabel} />}
      </div>
      {children}
    </section>
  )
}

export function SeeAll({ href, label = 'Ver todos' }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 rounded-xs text-sm font-medium text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      {label}
      <ArrowRight aria-hidden className="hidden size-3.5 md:inline" />
    </Link>
  )
}

/** Textos que dependem do período: "últimos 30 dias", "nos últimos 30 dias", "vs. 30 dias anteriores". */
export function periodTexts(p: PeriodValue): { span: string; inSpan: string; comparison: string } {
  if (p.preset === 'custom') return { span: 'período personalizado', inSpan: 'no período', comparison: 'vs. período anterior' }
  const days = p.preset.replace('d', '')
  return { span: `últimos ${days} dias`, inSpan: `nos últimos ${days} dias`, comparison: `vs. ${days} dias anteriores` }
}
