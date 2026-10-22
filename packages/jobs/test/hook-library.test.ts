import { afterAll, describe, expect, it } from 'vitest'
import { adminSql } from '@repo/db/testing'
import { embedHookLibrary } from '../src/handlers/hook-library.js'
import { endTestSql, fakeAI, fakeDeps } from './fakes.js'

// A biblioteca é global e outros pacotes testam em paralelo: este teste usa só as próprias linhas.
const MARK = `hook-teste-jobs-${Date.now()}`

afterAll(async () => {
  await adminSql`delete from public.hook_library where spoken_hook like ${`${MARK}%`}`
  await endTestSql()
  await adminSql.end()
})

describe('embedHookLibrary', () => {
  it('gera o embedding dos hooks sem embedding, com hook, modelo e tema', async () => {
    await adminSql`
      insert into public.hook_library (source, spoken_hook, framework, hook_structure, topic)
      values ('noe', ${`${MARK} um`}, 'Modelo X de Y', 'Educational', 'tema um'),
             ('noe', ${`${MARK} dois`}, null, 'Question', null)`
    const texts: string[] = []
    const deps = fakeDeps({
      ai: fakeAI({
        embed: async (t) => {
          texts.push(t)
          return Array.from({ length: 1536 }, (_, i) => (i === 2 ? 1 : 0))
        },
      }),
    })
    await embedHookLibrary(deps, { batch: 100 })
    const mine = await adminSql<{ missing: number }[]>`
      select count(*) filter (where embedding is null)::int as missing from public.hook_library where spoken_hook like ${`${MARK}%`}`
    expect(mine[0]!.missing).toBe(0)
    expect(texts).toContain(`${MARK} um\nModelo X de Y\ntema um`)
    expect(texts).toContain(`${MARK} dois`)

    // Tudo já tem embedding: nada a fazer.
    expect(await embedHookLibrary(deps, { batch: 100 })).toBe(0)
  })
})
