'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/cn'

const TABS = [
  { href: '/conectar', label: 'Assistente' },
  { href: '/conectar/redes', label: 'Redes' },
] as const

/** Abas de `/conectar`: o assistente (MCP) e as redes oficiais (publicação). */
export function ConnectTabs() {
  const path = usePathname()
  return (
    <nav aria-label="Conectar" className="flex gap-1 border-b border-border px-4 md:px-10">
      {TABS.map((t) => {
        const active = path === t.href
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-body',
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
