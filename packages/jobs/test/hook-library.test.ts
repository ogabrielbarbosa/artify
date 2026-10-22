import { afterAll, describe, expect, it } from 'vitest'
import { adminSql } from '@repo/db/testing'
import { embedHookLibrary } from '../src/handlers/hook-library.js'
import { endTestSql, fakeAI, fakeDeps } from './fakes.js'

afterAll(async () => {
  await adminSql`update public.hook_library set embedding = null`
  await endTestSql()
  await adminSql.end()
})

describe('embedHookLibrary', () => {
  it('gera o embedding dos hooks sem embedding, com hook, modelo e tema', async () => {
    await adminSql`update public.hook_library set embedding = null`
    const texts: string[] = []
    const deps = fakeDeps({
      ai: fakeAI({
        embed: async (t) => {
          texts.push(t)
          return Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0))
        },
      }),
    })
    const done = await embedHookLibrary(deps, { batch: 100 })
    const [{ total, missing }] = (await adminSql<{ total: number; missing: number }[]>`
      select count(*)::int as total, count(*) filter (where embedding is null)::int as missing from public.hook_library`) as unknown as [{ total: number; missing: number }]
    expect(total).toBeGreaterThan(500)
    expect(missing).toBe(0)
    expect(done).toBe(total)
    const [h] = await adminSql<{ spoken_hook: string; framework: string }[]>`
      select spoken_hook, framework from public.hook_library where framework is not null order by id limit 1`
    expect(texts.some((t) => t.includes(h!.spoken_hook) && t.includes(h!.framework))).toBe(true)

    // Tudo já tem embedding: nada a fazer.
    expect(await embedHookLibrary(deps, { batch: 100 })).toBe(0)
  })
})
