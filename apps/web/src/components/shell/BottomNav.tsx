'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/cn'
import { usePlatformFilter, withPlatform } from '@/lib/platform'
import { isActivePath, MAIN_NAV } from './AppSidebar'

/** Telas de tela cheia com barra própria: o editor de carrossel. */
export function hidesBottomNav(pathname: string): boolean {
  return pathname.startsWith('/carrosseis/')
}

/** Abaixo de 768 px a navegação principal fica embaixo, ao alcance do polegar (56 + área segura). */
export function BottomNav() {
  const pathname = usePathname()
  const platform = usePlatformFilter()
  if (hidesBottomNav(pathname)) return null
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-bg-deep/95 pb-safe backdrop-blur md:hidden"
    >
      <ul className="grid h-14 grid-cols-5">
        {MAIN_NAV.map((item) => {
          const active = isActivePath(pathname, item.href)
          const Icon = item.icon
          return (
            <li key={item.href}>
              <Link
                href={item.scoped ? withPlatform(item.href, platform) : item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-1 text-micro font-medium transition-colors',
                  'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  active ? 'text-text-primary' : 'text-text-tertiary',
                )}
              >
                <Icon aria-hidden className={cn('size-5', active && 'text-brand')} />
                {item.short ?? item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
