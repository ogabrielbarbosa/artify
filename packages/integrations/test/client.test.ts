import { describe, expect, it } from 'vitest'
import { ApifyRunError, runActor, type ApifyLike } from '../src/apify/client.js'

const fake = (status: string): ApifyLike => ({
  actor: () => ({ call: async () => ({ id: 'run1', status, defaultDatasetId: 'ds1' }) }),
  dataset: () => ({ listItems: async () => ({ items: [{ a: 1 }] }) }),
})

describe('runActor', () => {
  it('SUCCEEDED devolve os itens', async () => {
    expect(await runActor('t', 'x/y', {}, { client: fake('SUCCEEDED') })).toEqual([{ a: 1 }])
  })

  it.each(['FAILED', 'ABORTED', 'TIMED-OUT'])('%s lança ApifyRunError', async (status) => {
    const err = await runActor('t', 'x/y', {}, { client: fake(status) }).catch((e) => e)
    expect(err).toBeInstanceOf(ApifyRunError)
    expect(err).toMatchObject({ status, runId: 'run1' })
  })
})
