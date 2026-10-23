import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { AI } from '@repo/integrations'
import { voiceGuide } from '../src/handlers/voice-guide.js'
import { VoiceGuideOutput } from '../src/voice/schema.js'
import { endTestSql, fakeAI, fakeDeps } from './fakes.js'
import { created, getJob, newJob } from './helpers.js'
import { setGuide, voiceCompany, voicePost, type VoiceCompany } from './voice-helpers.js'

const RAW = readFileSync(new URL('./fixtures/voice-guide.json', import.meta.url), 'utf8')

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

/** Saída do Gemini da fixture com os ids reais dos posts. */
function fixture(ids: string[]): VoiceGuideOutput {
  return VoiceGuideOutput.parse(JSON.parse(RAW.replace('__POST_0__', ids[0]!).replace('__POST_1__', ids[1]!)))
}

/** 6 posts do Instagram: o 1º tem a citação real; "bora" aparece em 2, "sem enrolação" em 1. */
async function sixIgPosts(c: VoiceCompany): Promise<string[]> {
  const captions = [
    'Olha só isso: automatizei meu atendimento inteiro com n8n. Bora?',
    'Bora testar a automação nova que eu montei hoje de manhã',
    'Sem enrolação: o passo a passo completo do meu fluxo de vendas',
    'Mais um post com legenda longa o bastante para entrar no guia',
    'Outro post com legenda longa o bastante para entrar no guia de voz',
    'Último post com legenda longa o bastante para entrar no guia de voz',
  ]
  const ids: string[] = []
  for (const caption of captions) ids.push(await voicePost(c, c.ownIg, { caption }))
  return ids
}

function recordingAI(respond: (text: string) => Promise<VoiceGuideOutput> | VoiceGuideOutput) {
  const calls: { system: string; text: string }[] = []
  const ai = fakeAI({
    structured: (async (args: { system: string; text: string }) => {
      calls.push({ system: args.system, text: args.text })
      return respond(args.text)
    }) as AI['structured'],
  })
  return { ai, calls }
}

const guideOf = async (companyId: string) =>
  (
    await adminSql<{ voice_guide: string | null; voice_guide_source: string | null; voice_guide_post_count: number; updated_by: string | null }[]>`
      select voice_guide, voice_guide_source, voice_guide_post_count, updated_by from business_profile where company_id = ${companyId}`
  )[0]

describe('voiceGuide', () => {
  it('fonte nula → grava auto com a contagem de posts; não toca updated_by', async () => {
    const c = await voiceCompany()
    const ids = await sixIgPosts(c)
    await adminSql`insert into business_profile (company_id, what_you_do, updated_by, tones) values (${c.companyId}, 'x', ${c.userId}, ${['Direto']})`
    const { ai, calls } = recordingAI(() => fixture(ids))
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).toBe('written')
    const g = await guideOf(c.companyId)
    expect(g).toMatchObject({ voice_guide_source: 'auto', voice_guide_post_count: 6, updated_by: c.userId })
    expect(g!.voice_guide).toContain('## Instagram')
    expect(g!.voice_guide).toContain('Olha só isso: automatizei meu atendimento inteiro')
    expect(g!.voice_guide).toContain('"bora"')
    // Citação inventada e expressão de um post só ficam de fora.
    expect(g!.voice_guide).not.toContain('Eu nunca disse')
    expect(g!.voice_guide).not.toContain('sem enrolação')
    // O Gemini recebe o contexto do perfil e os posts.
    expect(calls[0]!.text).toContain('Direto')
    expect(calls[0]!.text).toContain(ids[0]!)
    expect(calls[0]!.system).toMatch(/como ela fala/)
  })

  it('fonte manual → não chama o Gemini', async () => {
    const c = await voiceCompany()
    await sixIgPosts(c)
    await setGuide(c.companyId, { voiceGuide: 'meu', source: 'manual' })
    const { ai, calls } = recordingAI(() => {
      throw new Error('não devia chamar')
    })
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId, force: true })).toBe('skipped')
    expect(calls).toHaveLength(0)
    expect((await guideOf(c.companyId))!.voice_guide).toBe('meu')
  })

  it('pessoa edita enquanto o Gemini responde → o texto dela fica', async () => {
    const c = await voiceCompany()
    const ids = await sixIgPosts(c)
    const { ai } = recordingAI(async () => {
      await setGuide(c.companyId, { voiceGuide: 'meu', source: 'manual' })
      return fixture(ids)
    })
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).toBe('skipped')
    expect(await guideOf(c.companyId)).toMatchObject({ voice_guide: 'meu', voice_guide_source: 'manual' })
  })

  it('4 posts → skipped; forçado com job → job failed not_enough_posts', async () => {
    const c = await voiceCompany()
    for (let i = 0; i < 4; i++) await voicePost(c, c.ownIg)
    const { ai, calls } = recordingAI(() => fixture(['a', 'b']))
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).toBe('skipped')
    const jobId = await newJob(c, c.ownIg, 'voice_guide')
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId, jobId, force: true })).toBe('not_enough_posts')
    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'not_enough_posts' })
    expect(calls).toHaveLength(0)
  })

  it('só LinkedIn → só a seção LinkedIn; seção de rede sem posts é descartada', async () => {
    const c = await voiceCompany()
    const ids: string[] = []
    for (let i = 0; i < 6; i++)
      ids.push(await voicePost(c, c.ownLi, { platform: 'linkedin', caption: `Post do LinkedIn número ${i}, escrito com calma e sem pressa.` }))
    const { ai, calls } = recordingAI(() => ({
      summary: 'Escreve com calma.',
      platforms: [
        { ...fixture(ids).platforms[0]!, platform: 'linkedin', examples: [], expressions: ['escrito com calma'] },
        { ...fixture(ids).platforms[0]!, platform: 'instagram', examples: [] },
      ],
    }))
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).toBe('written')
    const g = (await guideOf(c.companyId))!.voice_guide!
    expect(g).toContain('## LinkedIn')
    expect(g).not.toContain('## Instagram')
    expect(g).toContain('"escrito com calma"')
    expect(calls[0]!.text).toContain('linkedin')
  })

  it('coleta própria em andamento → reagenda com o mesmo payload e não grava', async () => {
    const c = await voiceCompany()
    await sixIgPosts(c)
    await newJob(c, c.ownIg, 'ingest_account')
    const { ai, calls } = recordingAI(() => fixture(['a', 'b']))
    const deps = fakeDeps({ ai })
    const data = { companyId: c.companyId }
    expect(await voiceGuide(deps, data)).toBe('rescheduled')
    expect(deps.enqueued).toEqual([{ queue: 'voice_guide', data }])
    expect(calls).toHaveLength(0)
    expect(await guideOf(c.companyId)).toBeUndefined()
  })

  it('coleta de rival em andamento não reagenda', async () => {
    const c = await voiceCompany()
    const ids = await sixIgPosts(c)
    await newJob(c, c.rival, 'sync_account')
    const { ai } = recordingAI(() => fixture(ids))
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).toBe('written')
  })

  it('com jobId e sucesso → job succeeded', async () => {
    const c = await voiceCompany()
    const ids = await sixIgPosts(c)
    const jobId = await newJob(c, c.ownIg, 'voice_guide')
    const { ai } = recordingAI(() => fixture(ids))
    expect(await voiceGuide(fakeDeps({ ai }), { companyId: c.companyId, jobId, force: true })).toBe('written')
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('Gemini lança → rejeita (retry do pg-boss)', async () => {
    const c = await voiceCompany()
    await sixIgPosts(c)
    const { ai } = recordingAI(() => {
      throw new Error('gemini fora do ar')
    })
    await expect(voiceGuide(fakeDeps({ ai }), { companyId: c.companyId })).rejects.toThrow('gemini fora do ar')
  })
})
