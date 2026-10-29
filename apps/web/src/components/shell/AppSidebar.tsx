'use client'

import type { LucideIcon } from 'lucide-react'
import {
  ChevronsUpDown,
  Download,
  BookOpen,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Plug,
  Settings,
  Shield,
  SquareKanban,
  UserRound,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Avatar, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui'
import { signOut } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { usePlatformFilter, withPlatform } from '@/lib/platform'
import { useWorkspace, type Workspace } from '@/lib/workspace'
import { useInstallApp } from './InstallApp'
import { Logo } from './Logo'
import { SidebarSpotlight } from './SidebarSpotlight'

/** `scoped`: o link carrega o filtro global de rede (`?rede=`). */
/** `short`: rótulo da barra de baixo do celular, quando o do menu não cabe. */
type NavItem = { href: string; label: string; short?: string; icon: LucideIcon; scoped?: boolean }

export const MAIN_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, scoped: true },
  { href: '/biblioteca', label: 'Meus posts', short: 'Posts', icon: LibraryBig, scoped: true },
  { href: '/base', label: 'Base de conhecimento', short: 'Base', icon: BookOpen, scoped: true },
  { href: '/pipeline', label: 'Pipeline', icon: SquareKanban, scoped: true },
  { href: '/conexoes', label: 'Conexões', icon: Plug, scoped: true },
]

/** Item ativo pela rota, subrotas incluídas. */
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Sidebar Item: H36, r 8, p 0/10, g 10, ícone 16, label 14. */
export function SidebarLink({ item, pathname, onNavigate }: { item: NavItem; pathname: string; onNavigate?: () => void }) {
  const active = isActivePath(pathname, item.href)
  const Icon = item.icon
  const platform = usePlatformFilter()
  return (
    <Link
      href={item.scoped ? withPlatform(item.href, platform) : item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group/link press relative flex h-9 w-full items-center gap-2.5 rounded-sm px-2.5 text-body',
        'outline-none focus-visible:outline-2 focus-visible:outline-ring',
        active ? 'bg-muted font-medium text-text-primary' : 'text-text-secondary hover:bg-muted/60 hover:text-text-primary',
      )}
    >
      {/* Marca do item ativo na borda da barra: entra crescendo quando a rota muda. */}
      {active && (
        <span aria-hidden className="absolute inset-y-2 -left-2.5 w-0.75 animate-indicator-in rounded-r-full bg-brand" />
      )}
      <Icon
        aria-hidden
        className={cn(
          'size-4 shrink-0 transition-[color,scale] duration-200 ease-spring group-hover/link:scale-110',
          active && 'text-brand',
        )}
      />
      <span className="flex-1 truncate">{item.label}</span>
    </Link>
  )
}

/** Navegação do rodapé: Configurações e Admin (só superadmin). O assistente fica em Conexões → Assistente (F). */
export function FooterNav({ ws, pathname, onNavigate }: { ws: Workspace; pathname: string; onNavigate?: () => void }) {
  return (
    <>
      <SidebarLink item={{ href: '/configuracoes', label: 'Configurações', icon: Settings }} pathname={pathname} onNavigate={onNavigate} />
      {ws.isPlatformAdmin && (
        <SidebarLink item={{ href: '/admin', label: 'Admin', icon: Shield }} pathname={pathname} onNavigate={onNavigate} />
      )}
    </>
  )
}

export const displayName = (ws: Workspace) => ws.name?.trim() || ws.email
export const projectLabel = (ws: Workspace) => (ws.actingAsAdmin ? `${ws.companyName} (admin)` : ws.companyName)

/**
 * Menu do avatar: Perfil → /configuracoes, Instalar app (quando o navegador deixa), Sair → encerra a
 * sessão e vai para /login. No celular
 * (`withNav`) também leva a Configurações e Admin, que no desktop ficam no rodapé da barra lateral.
 */
export function UserMenuItems({ withNav = false }: { withNav?: boolean }) {
  const router = useRouter()
  const ws = useWorkspace()
  const installApp = useInstallApp()
  return (
    <>
      {withNav && (
        <>
          <DropdownMenuItem icon={Settings} onSelect={() => router.push('/configuracoes')}>
            Configurações
          </DropdownMenuItem>
          {ws.isPlatformAdmin && (
            <DropdownMenuItem icon={Shield} onSelect={() => router.push('/admin')}>
              Admin
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem icon={UserRound} onSelect={() => router.push('/configuracoes')}>
        Perfil
      </DropdownMenuItem>
      {installApp.available && (
        <DropdownMenuItem icon={Download} onSelect={installApp.start}>
          Instalar app
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={LogOut} onSelect={() => void signOut()}>
        Sair
      </DropdownMenuItem>
    </>
  )
}

/** App Sidebar: 240, f background-deep, borda direita. Some abaixo de 768 px (vira o topo e a barra inferior). */
export function AppSidebar() {
  const ws = useWorkspace()
  const pathname = usePathname()
  const name = displayName(ws)
  return (
    <aside className="hidden h-full w-60 shrink-0 flex-col border-r border-border bg-bg-deep md:flex">
      <div className="px-5 pt-5.5 pb-4.5">
        <Link href="/dashboard" aria-label="autor.ai — Dashboard" className="inline-flex rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
          <Logo />
        </Link>
      </div>
      <nav aria-label="Principal" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 py-1">
        {MAIN_NAV.map((item) => (
          <SidebarLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
      <SidebarSpotlight />
      <nav aria-label="Conta" className="flex flex-col gap-0.5 px-2.5 py-2">
        <FooterNav ws={ws} pathname={pathname} />
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Menu da conta"
          className="flex w-full cursor-pointer items-center gap-3 border-t border-border px-4.5 py-3.5 text-left outline-none hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <Avatar name={name} size={32} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium text-text-primary">{name}</span>
            <span className="truncate text-caption text-text-secondary">{projectLabel(ws)}</span>
          </span>
          <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-text-secondary" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-55">
          <UserMenuItems />
        </DropdownMenuContent>
      </DropdownMenu>
    </aside>
  )
}
