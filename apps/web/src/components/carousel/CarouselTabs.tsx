'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/cn'

const TABS = [
  { href: '/carrosseis', label: 'Carrosséis' },
  { href: '/carrosseis/templates', label: 'Templates' },
]

/** Abas da tela Carrosséis (H). */
export function CarouselTabs() {
  const pathname = usePathname()
  return (
    <nav aria-label="Carrosséis" className="flex gap-1 border-b border-border px-4 md:px-8">
      {TABS.map((t) => {
        const active = t.href === '/carrosseis' ? pathname === t.href : pathname.startsWith(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2.5 text-sm font-medium',
              active ? 'border-brand text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
