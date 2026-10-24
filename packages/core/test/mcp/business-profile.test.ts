import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { EMPTY_BUSINESS_PROFILE } from '../../src/business-profile.js'
import { PROMPTS, getPrompt } from '../../src/mcp/prompts.js'
import { makeCaller, type U } from './helpers.js'
import type { JobsPort } from '../../src/index.js'
import { TOOLS } from '../../src/mcp/index.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
const created: string[] = []

beforeAll(() => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(companyName: string): Promise<U> {
  const u = await createTestUser({ companyName })
  created.push(u.userId)
  return u
}

describe('get_business_profile / update_business_profile', () => {
  it('get_business_profile returns empty profile when no row', async () => {
    const a = await user('Perfil Vazio')
    await adminSql`update public.company set niche = 'odontologia' where id = ${a.companyId}`
    const res = await call('get_business_profile', {}, a)
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toEqual({ ...EMPTY_BUSINESS_PROFILE, niche: 'odontologia' })
    expect(res.content[0].text).toContain('Nicho: odontologia')
  })

  it('update_business_profile saves and is isolated', async () => {
    const a = await user('Perfil A')
    const b = await user('Perfil B')
    const res = await call('update_business_profile', { what_you_do: 'Mentoria para dentistas', tones: ['Direto'] }, a)
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({ what_you_do: 'Mentoria para dentistas', tones: ['Direto'] })
    expect(res.content[0].text).toContain('Mentoria para dentistas')

    const again = await call('get_business_profile', {}, a)
    expect(again.structuredContent).toMatchObject({ what_you_do: 'Mentoria para dentistas', tones: ['Direto'] })
    const other = await call('get_business_profile', {}, b)
    expect(other.structuredContent).toMatchObject({ what_you_do: null, tones: [], updated_at: null })
  })

  it('update_business_profile rejects over-limit', async () => {
    const a = await user('Perfil Limite')
    const res = await call('update_business_profile', { tones: ['a', 'b', 'c', 'd'] }, a)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('invalid_body')
    expect(res.content[0].text).toContain('tones')
  })

  it('update_business_profile with empty patch → invalid_body', async () => {
    const a = await user('Perfil Patch Vazio')
    const res = await call('update_business_profile', {}, a)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('invalid_body')
  })
})

describe('get_workspace com perfil de negócio', () => {
  it('get_workspace includes business profile summary', async () => {
    const a = await user('Workspace Perfil')
    const before = await call('get_workspace', {}, a)
    expect(before.structuredContent.business_profile).toEqual({ filled: false, summary: null, voice_guide: null })
    expect(before.content[0].text).toContain('Perfil de negócio: não preenchido')

    await call('update_business_profile', { tones: ['Direto'] }, a)
    const partial = await call('get_workspace', {}, a)
    expect(partial.structuredContent.business_profile).toMatchObject({ filled: false })
    expect((partial.structuredContent.business_profile as { summary: string }).summary).toBe('Tom: Direto.')

    await call(
      'update_business_profile',
      { what_you_do: 'Mentoria', audience: 'Dentistas recém-formados', pains: ['tempo'], cta_kind: 'link_bio' },
      a,
    )
    const after = await call('get_workspace', {}, a)
    const bp = after.structuredContent.business_profile as { filled: boolean; summary: string }
    expect(bp.filled).toBe(true)
    expect(bp.summary).toBe('Faz: Mentoria. Público: Dentistas recém-formados. Tom: Direto. CTA: Link na bio.')
    expect(after.content[0].text).toContain(
      'Perfil de negócio: preenchido — chame `get_business_profile` antes de criar ideias ou roteiros.',
    )
  })
})

describe('prompts e o perfil de negócio', () => {
  const COM_PERFIL = [
    'gerar_ideias',
    'desenvolver_ideia',
    'escrever_roteiro_reel',
    'escrever_carrossel',
    'escrever_post_linkedin',
    'pesquisa_do_dia',
  ]

  it('prompts mention get_business_profile', () => {
    for (const name of COM_PERFIL) {
      const text = getPrompt(name)!.render({})
      const roteiro = text.slice(text.indexOf('## Roteiro'))
      expect(roteiro, name).toMatch(/0\. Leia o perfil: .*`get_business_profile`/)
    }
    for (const p of PROMPTS) expect(p.render({}), p.name).toContain('Antes de gerar ideias, roteiros ou posts, chame `get_business_profile`')
  })

  it('every playbook tells the assistant to ask for empty fields', () => {
    for (const p of PROMPTS)
      expect(p.render({}), p.name).toContain('Se o playbook precisa de um campo do perfil que está vazio')
  })
})

describe('guia de voz no MCP', () => {
  it('get_business_profile devolve o guia e o texto traz a seção', async () => {
    const a = await user('Voz MCP')
    await adminSql`insert into business_profile (company_id, voice_guide, voice_guide_source, voice_guide_updated_at)
      values (${a.companyId}, '## Instagram\n**Ritmo:** curto.', 'auto', now())`
    const res = await call('get_business_profile', {}, a)
    expect(res.structuredContent).toMatchObject({ voice_guide: '## Instagram\n**Ritmo:** curto.', voice_guide_source: 'auto' })
    expect(res.structuredContent.voice_guide_updated_at).toEqual(expect.any(String))
    expect(res.content[0].text).toContain('## Guia de voz')
  })

  it('update_business_profile com voice_guide grava como manual', async () => {
    const a = await user('Voz Manual')
    const res = await call('update_business_profile', { voice_guide: 'Fala direto.' }, a)
    expect(res.structuredContent).toMatchObject({ voice_guide: 'Fala direto.', voice_guide_source: 'manual' })
  })

  it('regenerate_voice_guide enfileira para a company da pessoa e devolve job_id', async () => {
    const a = await user('Voz Regenera')
    const calls: unknown[] = []
    const jobs = {
      enqueueVoiceGuide: async (x: unknown) => (calls.push(x), { jobId: '11111111-1111-1111-1111-111111111111' }),
    } as unknown as JobsPort
    const res = await makeCaller(sql, jobs)('regenerate_voice_guide', {}, a)
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toEqual({ job_id: '11111111-1111-1111-1111-111111111111' })
    expect(res.content[0].text.trimEnd().endsWith('use `get_job` com `wait_seconds: 60` para acompanhar')).toBe(true)
    expect(calls).toEqual([expect.objectContaining({ companyId: a.companyId, origin: 'mcp' })])
  })

  it('descrições das tools do guia', () => {
    const d = (n: string) => TOOLS.find((t) => t.name === n)!.description
    expect(d('get_business_profile')).toContain('voice_guide')
    expect(d('update_business_profile')).toContain('não muda mais')
    expect(d('regenerate_voice_guide')).toMatch(/^Use quando a pessoa pede para refazer o guia de voz/)
    expect(d('regenerate_voice_guide')).toContain('confirme antes')
    expect(TOOLS.find((t) => t.name === 'regenerate_voice_guide')!.annotations).toMatchObject({ idempotentHint: true })
  })
})

