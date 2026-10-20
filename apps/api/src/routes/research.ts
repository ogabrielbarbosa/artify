import { runDailyResearch, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import type { AppEnv } from '../app.js'

/** Pesquisa do dia: dispara a rodada sob demanda (a leitura é pelo Supabase). Montado em `/v1`. */
export function researchRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>().post('/research/run', async (c) => {
    return c.json(await runDailyResearch(deps, c.get('ctx')), 202)
  })
}
