import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sb = vi.hoisted(() => {
  const state = { onStatus: null as ((status: string) => void) | null }
  const channel = {
    on: () => channel,
    subscribe: (cb?: (status: string) => void) => {
      state.onStatus = cb ?? null
      return channel
    },
  }
  return { state, client: { channel: () => channel, removeChannel: async () => {} } }
})
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => sb.client }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1' }) }))
const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('../../src/lib/api', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/api')>()),
  apiFetch: api.fetch,
}))

import { useRemoveAccount, useRemoveSubreddit } from '../../src/lib/queries/connections'
import { useCreateCardFromSource, useDeletePosts, usePostsRealtime } from '../../src/lib/queries/posts'

let qc: QueryClient
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

/** Chaves (o primeiro e o segundo elemento) que a ação invalidou. */
function invalidated(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map(([filters]) => (filters as { queryKey: unknown[] }).queryKey.slice(0, 2))
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  sb.state.onStatus = null
  api.fetch.mockReset()
})

describe('invalidação entre telas', () => {
  it('remover conta recarrega posts (Biblioteca/Dashboard) e a Pipeline', async () => {
    api.fetch.mockResolvedValue(undefined)
    const spy = vi.spyOn(qc, 'invalidateQueries')
    const { result } = renderHook(() => useRemoveAccount(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 'a-1' }))
    expect(invalidated(spy)).toEqual(
      expect.arrayContaining([
        ['accounts', 'c-1'],
        ['posts', 'c-1'],
        ['pipeline', 'c-1'],
      ]),
    )
  })

  it('remover subreddit recarrega os posts do Reddit e a Pipeline', async () => {
    api.fetch.mockResolvedValue(undefined)
    const spy = vi.spyOn(qc, 'invalidateQueries')
    const { result } = renderHook(() => useRemoveSubreddit(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 's-1' }))
    expect(invalidated(spy)).toEqual(
      expect.arrayContaining([
        ['subreddits', 'c-1'],
        ['reddit-posts', 'c-1'],
        ['pipeline', 'c-1'],
      ]),
    )
  })

  it('apagar posts recarrega a Pipeline (cards perdem a fonte)', async () => {
    api.fetch.mockResolvedValue({ deleted: 1 })
    const spy = vi.spyOn(qc, 'invalidateQueries')
    const { result } = renderHook(() => useDeletePosts(), { wrapper })
    await act(() => result.current.mutateAsync({ postIds: ['p-1'] }))
    expect(invalidated(spy)).toEqual(expect.arrayContaining([['posts', 'c-1'], ['pipeline', 'c-1']]))
  })

  it('criar card a partir de um post vai para a company do workspace e recarrega a Pipeline', async () => {
    api.fetch.mockResolvedValue({ card: { id: 'k-1', title: 't', format: 'reel', status: 'idea' } })
    const spy = vi.spyOn(qc, 'invalidateQueries')
    const { result } = renderHook(() => useCreateCardFromSource(), { wrapper })
    let card: unknown
    await act(async () => {
      card = await result.current.mutateAsync({ sourcePostId: 'p-1', title: 't', format: 'reel', platform: 'instagram' })
    })
    expect(card).toMatchObject({ id: 'k-1' })
    expect(api.fetch).toHaveBeenCalledWith('/v1/pipeline', {
      method: 'POST',
      json: { platform: 'instagram', sourcePostId: 'p-1', title: 't', format: 'reel' },
      companyId: 'c-1',
    })
    expect(invalidated(spy)).toEqual([['pipeline', 'c-1']])
  })
})

describe('usePostsRealtime', () => {
  it('a cada SUBSCRIBED (inclusive reconexão) recarrega as listas de posts', async () => {
    const spy = vi.spyOn(qc, 'invalidateQueries')
    renderHook(() => usePostsRealtime('c-1'), { wrapper })
    await waitFor(() => expect(sb.state.onStatus).not.toBeNull())

    act(() => sb.state.onStatus!('TIMED_OUT'))
    expect(spy).not.toHaveBeenCalled()
    act(() => sb.state.onStatus!('SUBSCRIBED'))
    act(() => sb.state.onStatus!('SUBSCRIBED'))
    expect(invalidated(spy)).toEqual([
      ['posts', 'c-1'],
      ['posts', 'c-1'],
    ])
  })
})
