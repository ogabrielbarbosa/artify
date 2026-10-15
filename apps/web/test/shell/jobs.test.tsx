import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void

const sb = vi.hoisted(() => {
  const state = {
    rows: [] as unknown[],
    handler: null as Handler | null,
    filter: null as unknown,
    calls: [] as [string, ...unknown[]][],
    removed: 0,
    onStatus: null as ((status: string) => void) | null,
  }
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'order']) {
    query[m] = (...args: unknown[]) => {
      state.calls.push([m, ...args])
      return query
    }
  }
  query.then = (resolve: (v: unknown) => void) => resolve({ data: state.rows, error: null })
  const channel = {
    on: (_type: string, filter: unknown, handler: Handler) => {
      state.filter = filter
      state.handler = handler
      return channel
    },
    subscribe: (cb?: (status: string) => void) => {
      state.onStatus = cb ?? null
      return channel
    },
  }
  const client = {
    from: (table: string) => {
      state.calls.push(['from', table])
      return query
    },
    channel: () => channel,
    removeChannel: () => {
      state.removed += 1
    },
  }
  return { state, client }
})
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => sb.client }))

import { useActiveJobs } from '../../src/lib/queries/jobs'

const row = (over: Record<string, unknown> = {}) => ({
  id: 'j-1',
  kind: 'ingest_account',
  status: 'running',
  progress: 3,
  total: 50,
  account_id: 'a-1',
  created_at: '2026-10-14T12:00:00Z',
  company_id: 'c-1',
  ...over,
})

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => {
  sb.state.rows = [{ ...row(), account: { handle: 'fulano' } }]
  sb.state.handler = null
  sb.state.calls = []
  sb.state.removed = 0
  sb.state.onStatus = null
})

describe('useActiveJobs', () => {
  it('lê os jobs ativos da company e escuta o Realtime filtrado por company_id', async () => {
    const { result, unmount } = renderHook(() => useActiveJobs('c-1'), { wrapper })
    await waitFor(() => expect(result.current.jobs).toHaveLength(1))

    expect(sb.state.calls).toContainEqual(['from', 'job'])
    expect(sb.state.calls).toContainEqual(['eq', 'company_id', 'c-1'])
    expect(sb.state.calls).toContainEqual(['in', 'status', ['queued', 'running']])
    expect(sb.state.filter).toEqual({ event: '*', schema: 'public', table: 'job', filter: 'company_id=eq.c-1' })

    // Progresso: atualiza o cache mantendo o @ da conta.
    act(() => sb.state.handler!({ eventType: 'UPDATE', new: row({ progress: 12 }), old: { id: 'j-1' } }))
    await waitFor(() => expect(result.current.jobs[0]).toMatchObject({ progress: 12, account: { handle: 'fulano' } }))

    // Terminou: sai da lista.
    act(() => sb.state.handler!({ eventType: 'UPDATE', new: row({ status: 'succeeded' }), old: { id: 'j-1' } }))
    await waitFor(() => expect(result.current.jobs).toHaveLength(0))

    unmount()
    expect(sb.state.removed).toBe(1)
  })

  it('job novo entra na lista (e busca o @ de novo)', async () => {
    sb.state.rows = []
    const { result } = renderHook(() => useActiveJobs('c-1'), { wrapper })
    await waitFor(() => expect(sb.state.handler).not.toBeNull())

    sb.state.rows = [{ ...row({ id: 'j-9', status: 'queued' }), account: { handle: 'novo' } }]
    act(() => sb.state.handler!({ eventType: 'INSERT', new: row({ id: 'j-9', status: 'queued' }), old: {} }))

    await waitFor(() => expect(result.current.jobs.map((j) => j.id)).toEqual(['j-9']))
    await waitFor(() => expect(result.current.jobs[0]!.account).toEqual({ handle: 'novo' }))
  })

  it('a cada SUBSCRIBED (inclusive reconexão) relê a lista: eventos perdidos no intervalo voltam', async () => {
    const { result } = renderHook(() => useActiveJobs('c-1'), { wrapper })
    await waitFor(() => expect(result.current.jobs).toHaveLength(1))
    expect(sb.state.onStatus).not.toBeNull()

    // Enquanto o canal esteve fora, o job terminou e outro entrou: nenhum evento chegou.
    sb.state.rows = [{ ...row({ id: 'j-2', status: 'queued' }), account: { handle: 'outro' } }]
    act(() => sb.state.onStatus!('CHANNEL_ERROR'))
    expect(result.current.jobs.map((j) => j.id)).toEqual(['j-1'])

    act(() => sb.state.onStatus!('SUBSCRIBED'))
    await waitFor(() => expect(result.current.jobs.map((j) => j.id)).toEqual(['j-2']))
  })
})
