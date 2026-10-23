import { z } from 'zod'
import { getBusinessProfile, updateBusinessProfile } from '../../actions/business-profile.js'
import {
  BusinessProfilePatch,
  businessProfileToText,
  CTA_KINDS,
  MARKETS,
  STAGES,
  VOICE_GUIDE_SOURCES,
  WEEKLY_VIDEOS,
} from '../../business-profile.js'
import type { ToolDef } from '../define.js'

const list = z.array(z.string())

/** Saída das duas tools: o perfil inteiro (campos vazios como `null` ou `[]`). */
export const BusinessProfileOutput = z.object({
  niche: z.string().nullable().describe('Nicho da company.'),
  what_you_do: z.string().nullable().describe('O que a pessoa faz / vende, nas palavras dela.'),
  market: z.enum(MARKETS).nullable(),
  offers: list.describe('O que vende (mentoria, curso, SaaS...).'),
  cta_kind: z.enum(CTA_KINDS).nullable().describe('CTA principal dos conteúdos.'),
  cta_detail: z.string().nullable().describe('Detalhe do CTA (palavra-chave, link, número).'),
  publish_platforms: list,
  tools: list.describe('Ferramentas que a pessoa usa e pode mostrar.'),
  audience: z.string().nullable().describe('Quem é o público.'),
  pains: list,
  desires: list,
  pillars: list.describe('Pilares de conteúdo.'),
  tones: list.describe('Tom de voz.'),
  goals: list.describe('Objetivo do conteúdo.'),
  always_do: list.describe('O que sempre fazer nos conteúdos.'),
  never_do: list.describe('O que nunca fazer nos conteúdos.'),
  stage: z.enum(STAGES).nullable(),
  weekly_videos: z.enum(WEEKLY_VIDEOS).nullable(),
  current_situation: z.string().nullable(),
  story: z.string().nullable().describe('História e diferencial.'),
  updated_at: z.string().nullable().describe('Última alteração; nulo se o perfil nunca foi salvo.'),
  voice_guide: z
    .string()
    .nullable()
    .describe('Guia de voz (markdown): ritmo, como abre e fecha, expressões, vocabulário e trechos reais. Use o `voice_guide` para escrever como a pessoa fala. Nulo = ainda não gerado.'),
  voice_guide_source: z
    .enum(VOICE_GUIDE_SOURCES)
    .nullable()
    .describe('`auto` = gerado dos posts dela; `manual` = editado pela pessoa (o autor.ai não muda mais).'),
  voice_guide_updated_at: z.string().nullable().describe('Quando o guia mudou por último.'),
})

export const getBusinessProfileTool: ToolDef<z.ZodObject<{}>, typeof BusinessProfileOutput> = {
  name: 'get_business_profile',
  title: 'Perfil de negócio',
  description:
    'Chame antes de gerar ideias, roteiros ou posts, para escrever na voz da pessoa: devolve o perfil de negócio da pessoa (o que faz, oferta, CTA, ' +
    'público, dores e desejos, pilares, tom de voz, o que sempre e nunca fazer, momento e história). Siga o tom, o ' +
    'sempre/nunca fazer, a oferta e o CTA dela em tudo que escrever. Campo vazio é dado ausente: pergunte, não invente.',
  input: z.object({}),
  output: BusinessProfileOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, _args, tc) {
    const data = await getBusinessProfile(tc.deps, ctx)
    return { summary: businessProfileToText(data), data }
  },
}

export const updateBusinessProfileTool: ToolDef<typeof BusinessProfilePatch, typeof BusinessProfileOutput> = {
  name: 'update_business_profile',
  title: 'Atualizar perfil de negócio',
  description:
    'Use para gravar no perfil de negócio o que a pessoa disse nesta conversa (ex.: o tom, o público, o CTA). Só grave ' +
    'o que ela confirmou: mostre o que vai salvar e espere o "sim". Mande só os campos que mudam (os outros ficam ' +
    'como estão); `null` limpa um texto, e uma lista enviada substitui a anterior inteira. Devolve o perfil completo.',
  input: BusinessProfilePatch,
  output: BusinessProfileOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const data = await updateBusinessProfile(tc.deps, ctx, args)
    return { summary: `Perfil de negócio salvo.\n\n${businessProfileToText(data)}`, data }
  },
}
