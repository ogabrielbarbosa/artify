'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { ToastProvider, TooltipProvider } from '@/components/ui'
import { useActiveJobs } from '@/lib/queries/jobs'
import { makeQueryClient } from '@/lib/query-client'
import { useWorkspace, WorkspaceProvider } from '@/lib/workspace'
import { AppSidebar } from './AppSidebar'
import { JobIndicator } from './JobIndicator'
import { MobileTopMenu } from './MobileTopMenu'
import { PlatformSelect } from './PlatformSelect'
import { SuperadminBanner } from './SuperadminBanner'

/** Provedores do app logado: React Query, dicas, toasts e o workspace (GET /v1/me). Também usados pelo onboarding. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

/** Shell logado: provedores + moldura (faixa de superadmin, navegação, indicador de jobs). */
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

/**
 * Sem conta própria a company ainda não passou pelo onboarding. O superadmin dentro de uma
 * company alheia fica no app (o Dashboard mostra o estado "Adicione seu Instagram").
 */
function needsOnboarding(ws: ReturnType<typeof useWorkspace>) {
  return !ws.ownAccount && !ws.actingAsAdmin
}

function ShellFrame({ children }: { children: ReactNode }) {
  const ws = useWorkspace()
  const router = useRouter()
  const redirect = needsOnboarding(ws)
  const { jobs } = useActiveJobs(ws.companyId)

  useEffect(() => {
    if (redirect) router.replace('/onboarding')
  }, [redirect, router])

  if (redirect) return null
  return (
    // Altura da janela: só o conteúdo rola; faixa, menu do topo e barra lateral ficam no lugar.
    <div className="flex h-dvh flex-col overflow-hidden">
      <SuperadminBanner />
      <MobileTopMenu />
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
        <main className="min-w-0 flex-1 overflow-y-auto pb-28">
          <PlatformSelect />
          {children}
        </main>
      </div>
      <JobIndicator jobs={jobs} />
    </div>
  )
}
