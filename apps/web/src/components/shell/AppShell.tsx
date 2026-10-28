'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { ToastProvider, TooltipProvider } from '@/components/ui'
import { useActiveJobs } from '@/lib/queries/jobs'
import { cn } from '@/lib/cn'
import { makeQueryClient } from '@/lib/query-client'
import { useWorkspace, WorkspaceProvider } from '@/lib/workspace'
import { AppSidebar } from './AppSidebar'
import { InstallAppProvider } from './InstallApp'
import { JobIndicator } from './JobIndicator'
import { BottomNav, hidesBottomNav } from './BottomNav'
import { MobileHeader } from './MobileHeader'
import { SuperadminBanner } from './SuperadminBanner'

/** Provedores do app logado: React Query, dicas, toasts e o workspace (GET /v1/me). Também usados pelo onboarding. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <WorkspaceProvider>
            <InstallAppProvider>{children}</InstallAppProvider>
          </WorkspaceProvider>
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

/** Shell logado: provedores + moldura (faixa de superadmin, navegação, indicador de jobs). No celular: topo + barra inferior. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      {/* O filtro de rede (`?rede=`) vem de useSearchParams, que numa rota estática pede um limite de Suspense. */}
      <Suspense fallback={null}>
        <ShellFrame>{children}</ShellFrame>
      </Suspense>
    </AppProviders>
  )
}

/** Volta do OAuth: é ela que cria a primeira conta própria, então não pode cair na trava. */
const OAUTH_RETURN = ['/conexoes/retorno', '/conectar/redes/retorno']

/**
 * Sem conta própria nem conexão a company ainda não passou pelo onboarding (o LinkedIn conectado
 * conta antes de o worker achar o perfil). O superadmin dentro de uma company alheia fica no app
 * (o Dashboard mostra o estado "Adicione seu Instagram").
 */
export function needsOnboarding(
  ws: Pick<ReturnType<typeof useWorkspace>, 'ownAccount' | 'actingAsAdmin'> & { hasConnection?: boolean },
  pathname: string,
) {
  return !ws.ownAccount && !ws.hasConnection && !ws.actingAsAdmin && !OAUTH_RETURN.includes(pathname)
}

function ShellFrame({ children }: { children: ReactNode }) {
  const ws = useWorkspace()
  const router = useRouter()
  const pathname = usePathname()
  const redirect = needsOnboarding(ws, pathname)
  const { jobs } = useActiveJobs(ws.companyId)

  useEffect(() => {
    if (redirect) router.replace('/onboarding')
  }, [redirect, router])

  if (redirect) return null
  return (
    // Altura da janela: só o conteúdo rola; faixa, menu do topo e barra lateral ficam no lugar.
    <div className="flex h-dvh flex-col overflow-hidden pt-safe max-md:bg-bg-deep">
      <SuperadminBanner />
      <MobileHeader />
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
        {/* No celular sobra espaço embaixo para a barra de navegação (56) e a área segura do iPhone. */}
        {/*
          A chave é a seção (`/biblioteca`, `/pipeline`…): ao trocar de seção a página entra com um fade curto
          e a rolagem volta ao topo; as abas de dentro de uma seção (`/conexoes/*`) não remontam.
        */}
        <main
          key={pathname.split('/')[1] ?? ''}
          className={cn(
            'min-w-0 flex-1 animate-page-in overflow-y-auto pb-28',
            !hidesBottomNav(pathname) && 'max-md:pb-[calc(10.5rem+env(safe-area-inset-bottom))]',
          )}
        >
          {children}
        </main>
      </div>
      <BottomNav />
      <JobIndicator jobs={jobs} />
    </div>
  )
}
