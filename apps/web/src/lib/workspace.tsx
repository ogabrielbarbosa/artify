'use client'

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { readActingCookie, writeActingCookie } from './acting-cookie'
import { ApiError, apiFetch, setActingCompany } from './api'
import type { AccountStatus } from './labels'

export type Workspace = {
  userId: string
  email: string
  name: string | null
  isPlatformAdmin: boolean
  companyId: string
  companyName: string
  niche: string | null
  actingAsAdmin: boolean
  ownAccount: { id: string; handle: string; status: AccountStatus } | null
}

/** Corpo de `GET /v1/me`. */
type Me = {
  user: { id: string; email: string; name: string | null; isPlatformAdmin: boolean }
  company: { id: string; name: string; niche: string | null }
  actingAsAdmin: boolean
  ownAccount: Workspace['ownAccount']
}

// enterCompany/leaveCompany são chamadas fora de hooks (ex.: botão "Entrar como"):
// o provider montado registra aqui o que elas precisam.
type Bindings = {
  queryClient: QueryClient
  navigate: (href: string) => void
  setActingId: (companyId: string | null) => void
}
let bindings: Bindings | null = null
let actingId: string | null = null

function setActing(companyId: string | null): void {
  actingId = companyId
  setActingCompany(companyId)
}

const WorkspaceContext = createContext<Workspace | null>(null)

const meKey = (companyId: string | null) => ['me', companyId ?? 'own'] as const

/** Carrega `GET /v1/me` com a company atuante (cookie `acting_company_id` → `x-company-id`). */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const [acting, setActingId] = useState<string | null>(readActingCookie)

  useEffect(() => {
    bindings = { queryClient, navigate: (href) => router.push(href), setActingId }
    return () => {
      bindings = null
    }
  }, [queryClient, router])

  useEffect(() => setActing(acting), [acting])

  const me = useQuery({
    queryKey: meKey(acting),
    queryFn: async () => {
      // Antes de qualquer chamada: tudo que sair daqui em diante leva esta company.
      setActing(acting)
      try {
        return await apiFetch<Me>('/v1/me')
      } catch (err) {
        // Cookie de company que não dá mais acesso (ex.: deixou de ser superadmin): volta para a própria.
        if (err instanceof ApiError && err.status === 403 && acting !== null) {
          writeActingCookie(null)
          setActing(null)
          setActingId(null)
        }
        throw err
      }
    },
    retry: false,
  })
  const forbidden = me.error instanceof ApiError && me.error.status === 403 && acting !== null

  const workspace = useMemo<Workspace | null>(() => {
    const d = me.data
    if (!d) return null
    return {
      userId: d.user.id,
      email: d.user.email,
      name: d.user.name,
      isPlatformAdmin: d.user.isPlatformAdmin,
      companyId: d.company.id,
      companyName: d.company.name,
      niche: d.company.niche,
      actingAsAdmin: d.actingAsAdmin,
      ownAccount: d.ownAccount,
    }
  }, [me.data])

  if (!workspace) return <WorkspaceFallback failed={me.isError && !forbidden} onRetry={() => void me.refetch()} />
  return <WorkspaceContext value={workspace}>{children}</WorkspaceContext>
}

function WorkspaceFallback({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg p-4" aria-busy={!failed}>
      {failed ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-body text-text-secondary">Não conseguimos carregar seu projeto.</p>
          <button type="button" onClick={onRetry} className="text-body font-medium text-text-primary underline">
            Tentar de novo
          </button>
        </div>
      ) : (
        <span role="status" className="text-sm text-text-tertiary">
          Carregando…
        </span>
      )}
    </div>
  )
}

export function useWorkspace(): Workspace {
  const ws = useContext(WorkspaceContext)
  if (!ws) throw new Error('useWorkspace fora do WorkspaceProvider')
  return ws
}

/** Superadmin "entra" numa company: `POST /v1/admin/enter` com `x-company-id` (grava o log de acesso). */
export async function enterCompany(companyId: string): Promise<void> {
  const previous = actingId
  setActing(companyId)
  try {
    await apiFetch('/v1/admin/enter', { method: 'POST' })
  } catch (err) {
    setActing(previous)
    throw err
  }
  writeActingCookie(companyId)
  bindings?.setActingId(companyId)
  await bindings?.queryClient.invalidateQueries()
  bindings?.navigate('/')
}

/** Sai da company alheia e volta para o Admin, de onde o superadmin entrou. */
export function leaveCompany(): void {
  writeActingCookie(null)
  setActing(null)
  bindings?.setActingId(null)
  void bindings?.queryClient.invalidateQueries()
  bindings?.navigate('/admin')
}
