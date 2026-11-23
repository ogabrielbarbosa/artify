import { describe, expect, it } from 'vitest'
import { APIFY_ACTOR_TIMEOUT_SECS, ApifyRunError, CollectionPausedError, runActor, setCollectionPaused, type ApifyLike } from '../src/apify/client.js'

const fake = (status: string): ApifyLike => ({
  actor: () => ({ call: async () => ({ id: 'run1', status, defaultDatasetId: 'ds1' }) }),
  dataset: () => ({ listItems: async () => ({ items: [{ a: 1 }] }) }),
})

describe('runActor', () => {
  it('pausado não chega ao Apify; despausado volta a rodar', async () => {
    let calls = 0
    const base = fake('SUCCEEDED')
    const client: ApifyLike = { ...base, actor: (id) => (calls++, base.actor(id)) }
    setCollectionPaused(true)
    try {
      await expect(runActor('t', 'x/y', {}, { client })).rejects.toBeInstanceOf(CollectionPausedError)
      expect(calls).toBe(0)
    } finally {
      setCollectionPaused(false)
    }
    expect(await runActor('t', 'x/y', {}, { client })).toEqual([{ a: 1 }])
  })

  it('SUCCEEDED devolve os itens', async () => {
    expect(await runActor('t', 'x/y', {}, { client: fake('SUCCEEDED') })).toEqual([{ a: 1 }])
  })

  it.each(['FAILED', 'ABORTED', 'TIMED-OUT'])('%s lança ApifyRunError', async (status) => {
    const err = await runActor('t', 'x/y', {}, { client: fake(status) }).catch((e) => e)
    expect(err).toBeInstanceOf(ApifyRunError)
    expect(err).toMatchObject({ status, runId: 'run1' })
  })

  it('passa o timeout do run ao Apify e limita a espera do client', async () => {
    const calls: unknown[] = []
    const client: ApifyLike = {
      actor: () => ({
        call: async (_input, options) => {
          calls.push(options)
          return { id: 'run1', status: 'SUCCEEDED', defaultDatasetId: 'ds1' }
        },
      }),
      dataset: () => ({ listItems: async () => ({ items: [] }) }),
    }
    await runActor('t', 'x/y', { a: 1 }, { client })
    expect(calls).toEqual([{ timeout: APIFY_ACTOR_TIMEOUT_SECS, waitSecs: expect.any(Number) }])
    const { waitSecs } = calls[0] as { waitSecs: number }
    expect(waitSecs).toBeGreaterThan(APIFY_ACTOR_TIMEOUT_SECS)
    expect(APIFY_ACTOR_TIMEOUT_SECS).toBe(1500)
  })

  it('run que ainda não terminou quando a espera acaba lança ApifyRunError', async () => {
    const err = await runActor('t', 'x/y', {}, { client: fake('RUNNING') }).catch((e) => e)
    expect(err).toBeInstanceOf(ApifyRunError)
  })
})
