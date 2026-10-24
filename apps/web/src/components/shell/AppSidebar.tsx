'use client'

import type { LucideIcon } from 'lucide-react'
import {
  ChevronsUpDown,
  GalleryHorizontal,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Plug,
  Settings,
  Shield,
  Sparkles,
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
import { Logo } from './Logo'

/** `scoped`: o link carrega o filtro global de rede (`?rede=`). */
type NavItem = { href: string; label: string; icon: LucideIcon; scoped?: boolean }

export const MAIN_NAV: NavItem[] = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, scoped: true },
  { href: '/biblioteca', label: 'Biblioteca', icon: LibraryBig, scoped: true },
  { href: '/pipeline', label: 'Pipeline', icon: SquareKanban, scoped: true },
  { href: '/carrosseis', label: 'Carrosséis', icon: GalleryHorizontal, scoped: true },
  { href: '/conexoes', label: 'Conexões', icon: Plug, scoped: true },
]

/** Item ativo pela rota: `/` só na raiz; os demais incluem as subrotas. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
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
        'flex h-9 w-full items-center gap-2.5 rounded-sm px-2.5 text-body transition-colors',
        'outline-none focus-visible:outline-2 focus-visible:outline-ring',
        active ? 'bg-muted font-medium text-text-primary' : 'text-text-secondary hover:bg-muted/60 hover:text-text-primary',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1 truncate">{item.label}</span>
    </Link>
  )
}

/** CTA "Conectar assistente" → `/conectar`: H40, borda e fundo da marca, texto lime. */
export function ConnectAssistantLink({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const active = isActivePath(pathname, '/conectar')
  return (
    <Link
      href="/conectar"
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-10 w-full items-center gap-2.5 rounded-sm border border-brand-border px-2.5 text-body font-medium text-outlier-viral transition-colors',
        'outline-none focus-visible:outline-2 focus-visible:outline-ring',
        active ? 'bg-brand/14' : 'bg-brand/6 hover:bg-brand/10',
      )}
    >
      <Sparkles aria-hidden className="size-4 shrink-0" />
      <span className="flex-1 truncate">Conectar assistente</span>
    </Link>
  )
}

/** Navegação do rodapé: Conectar assistente, Configurações e Admin (só superadmin). */
export function FooterNav({ ws, pathname, onNavigate }: { ws: Workspace; pathname: string; onNavigate?: () => void }) {
  return (
    <>
      <ConnectAssistantLink pathname={pathname} onNavigate={onNavigate} />
      <SidebarLink item={{ href: '/configuracoes', label: 'Configurações', icon: Settings }} pathname={pathname} onNavigate={onNavigate} />
      {ws.isPlatformAdmin && (
        <SidebarLink item={{ href: '/admin', label: 'Admin', icon: Shield }} pathname={pathname} onNavigate={onNavigate} />
      )}
    </>
  )
}

export const displayName = (ws: Workspace) => ws.name?.trim() || ws.email
export const projectLabel = (ws: Workspace) => (ws.actingAsAdmin ? `${ws.companyName} (admin)` : ws.companyName)

/** Menu do avatar: Perfil → /configuracoes, Sair → encerra a sessão e vai para /login. */
export function UserMenuItems() {
  const router = useRouter()
  return (
    <>
      <DropdownMenuItem icon={UserRound} onSelect={() => router.push('/configuracoes')}>
        Perfil
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={LogOut} onSelect={() => void signOut()}>
        Sair
      </DropdownMenuItem>
    </>
  )
}

/** App Sidebar: 240, f background-deep, borda direita. Some abaixo de 768 px (vira o menu do topo). */
export function AppSidebar() {
  const ws = useWorkspace()
  const pathname = usePathname()
  const name = displayName(ws)
  return (
    <aside className="hidden h-full w-60 shrink-0 flex-col border-r border-border bg-bg-deep md:flex">
      <div className="px-5 pt-5.5 pb-4.5">
        <Link href="/" aria-label="autor.ai — Dashboard" className="inline-flex rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
          <Logo />
        </Link>
      </div>
      <nav aria-label="Principal" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 py-1">
        {MAIN_NAV.map((item) => (
          <SidebarLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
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
