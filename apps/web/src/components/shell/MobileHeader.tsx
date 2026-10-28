'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Avatar, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'
import { displayName, projectLabel, UserMenuItems } from './AppSidebar'
import { hidesBottomNav } from './BottomNav'
import { Logo } from './Logo'

/**
 * Abaixo de 768 px a barra lateral vira este topo (56): logo e avatar com o menu da conta
 * (Configurações, Admin, Instalar app, Sair). A navegação principal fica na `BottomNav`.
 */
export function MobileHeader() {
  const ws = useWorkspace()
  const pathname = usePathname()
  const name = displayName(ws)
  // O editor de carrossel tem a barra dele.
  if (hidesBottomNav(pathname)) return null
  return (
    <header className="z-30 shrink-0 border-b border-border bg-bg-deep md:hidden">
      <div className="flex h-14 items-center justify-between gap-3 px-4">
        <Link href="/dashboard" aria-label="autor.ai — Dashboard" className="rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
          <Logo />
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Menu da conta"
            className="grid size-10 cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Avatar name={name} size={28} />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel className="normal-case">
              <span className="block truncate text-sm text-text-primary">{name}</span>
              <span className="block truncate">{projectLabel(ws)}</span>
            </DropdownMenuLabel>
            <UserMenuItems withNav />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
