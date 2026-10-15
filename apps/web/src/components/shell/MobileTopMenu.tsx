'use client'

import { Menu, X } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Avatar, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'
import { displayName, FooterNav, MAIN_NAV, projectLabel, SidebarLink, UserMenuItems } from './AppSidebar'
import { Logo } from './Logo'

/** Abaixo de 768 px a barra lateral vira este menu no topo (56): logo, avatar e `<menu>`. */
export function MobileTopMenu() {
  const ws = useWorkspace()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const name = displayName(ws)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => setOpen(false)

  return (
    <div className="relative z-30 shrink-0 md:hidden">
      <div className="flex h-14 items-center justify-between gap-3 border-b border-border bg-bg-deep px-4">
        <Link href="/" onClick={close} aria-label="autor.ai — Dashboard" className="rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
          <Logo />
        </Link>
        <div className="flex items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Menu da conta" className="cursor-pointer rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <Avatar name={name} size={28} />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel className="normal-case">
                <span className="block truncate text-sm text-text-primary">{name}</span>
                <span className="block truncate">{projectLabel(ws)}</span>
              </DropdownMenuLabel>
              <UserMenuItems />
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            aria-label={open ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((v) => !v)}
            className="grid size-8 cursor-pointer place-items-center rounded-sm text-text-primary outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            {open ? <X aria-hidden className="size-5.5" /> : <Menu aria-hidden className="size-5.5" />}
          </button>
        </div>
      </div>
      {open && (
        <>
          <div aria-hidden className="absolute inset-x-0 top-14 h-dvh bg-bg-deep/70" onClick={close} />
          <nav
            id="mobile-nav"
            aria-label="Principal"
            className="absolute inset-x-0 top-14 flex flex-col gap-0.5 border-b border-border bg-bg-deep p-2.5 shadow-overlay"
          >
            {MAIN_NAV.map((item) => (
              <SidebarLink key={item.href} item={item} pathname={pathname} onNavigate={close} />
            ))}
            <div className="my-2 h-px bg-border" />
            <FooterNav ws={ws} pathname={pathname} onNavigate={close} />
          </nav>
        </>
      )}
    </div>
  )
}
