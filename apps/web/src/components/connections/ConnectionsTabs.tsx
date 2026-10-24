'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/cn'

/** Abas de Conexões (F): cada uma é uma rota (link direto, voltar do navegador e `returnTo` do OAuth). */
export const CONNECTIONS_TABS = [
  { href: '/conexoes', label: 'Minhas redes' },
  { href: '/conexoes/inspiracao', label: 'Inspiração' },
  { href: '/conexoes/assistente', label: 'Assistente' },
  { href: '/conexoes/coletas', label: 'Coletas' },
] as const

export function ConnectionsTabs() {
  const path = usePathname()
  return (
    <nav aria-label="Conexões" className="flex gap-1 overflow-x-auto border-b border-border px-4 md:px-8">
      {CONNECTIONS_TABS.map((t) => {
        const active = path === t.href
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px shrink-0 border-b-2 px-3 py-2 text-body',
              active ? 'border-text-primary font-medium text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
