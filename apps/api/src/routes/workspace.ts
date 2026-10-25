import { deleteCompany, regenerateVoiceGuide, updateBusinessProfile, updateCompany, updateProfile, type ActionDeps } from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

// Nome vazio e patch sem campos são regra do core (`invalid_body`).
const CompanyBody = z.object({ name: z.string().optional(), niche: z.string().nullable().optional() })
// A validação fina (limites, enums, patch vazio) é do core.
const BusinessProfileBody = z.record(z.string(), z.unknown())
const ProfileBody = z.object({ name: z.string() })

/** Configurações do workspace: company e perfil. Montado em `/v1`. */
export function workspaceRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .patch('/company', async (c) => {
      const body = await readBody(c, CompanyBody)
      if (!body) return invalidBody(c)
      return c.json({ company: await updateCompany(deps, c.get('ctx'), body) })
    })
    // Zona de perigo: apaga o projeto inteiro (só o owner) e devolve o que sobra para a pessoa.
    .delete('/company', async (c) => {
      const { nextCompanyId } = await deleteCompany(deps, c.get('ctx'))
      return c.json({ next_company_id: nextCompanyId })
    })
    .patch('/business-profile', async (c) => {
      const body = await readBody(c, BusinessProfileBody)
      if (!body) return invalidBody(c)
      return c.json({ business_profile: await updateBusinessProfile(deps, c.get('ctx'), body) })
    })
    // B — "Gerar de novo" o guia de voz a partir dos posts (volta a fonte para `auto`).
    .post('/business-profile/voice-guide', async (c) => {
      const { jobId } = await regenerateVoiceGuide(deps, c.get('ctx'))
      return c.json({ job_id: jobId }, 202)
    })
    .patch('/profile', async (c) => {
      const body = await readBody(c, ProfileBody)
      if (!body) return invalidBody(c)
      return c.json({ profile: await updateProfile(deps, c.get('ctx'), body) })
    })
}
