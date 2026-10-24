import { z } from 'zod'

// Módulo puro (só zod): o web importa por `@repo/core/business-profile`.

export const MARKETS = ['b2c', 'b2b', 'both'] as const
export const CTA_KINDS = ['link_bio', 'dm_keyword', 'site', 'whatsapp', 'follow'] as const
export const STAGES = ['starting', 'growing', 'scaling', 'established'] as const
export const WEEKLY_VIDEOS = ['1', '2-3', '4-6', 'daily'] as const
/** Guia de voz: `auto` (gerado dos posts pelo worker) ou `manual` (a pessoa editou; o worker não muda mais). */
export const VOICE_GUIDE_SOURCES = ['auto', 'manual'] as const

export type Market = (typeof MARKETS)[number]
export type CtaKind = (typeof CTA_KINDS)[number]
export type Stage = (typeof STAGES)[number]
export type WeeklyVideos = (typeof WEEKLY_VIDEOS)[number]
export type VoiceGuideSource = (typeof VOICE_GUIDE_SOURCES)[number]

export const BUSINESS_LIMITS = {
  niche: 120,
  what_you_do: 500,
  audience: 500,
  current_situation: 1000,
  story: 1000,
  cta_detail: 200,
  item: 120,
  offers: 10,
  publish_platforms: 6,
  tools: 30,
  pains: 5,
  desires: 5,
  pillars: 5,
  tones: 3,
  goals: 5,
  always_do: 10,
  never_do: 10,
  voice_guide: 4000,
} as const

export const OFFER_OPTIONS: readonly string[] = [
  'Mentoria',
  'Curso',
  'Consultoria',
  'Serviço/agência',
  'SaaS/produto',
  'Infoproduto',
  'Produto físico',
  'Ainda não vendo',
]
export const PUBLISH_PLATFORM_OPTIONS: readonly string[] = ['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'X', 'Threads']
export const TOOL_OPTIONS: readonly string[] = [
  'Notion',
  'ChatGPT',
  'Claude',
  'CapCut',
  'Canva',
  'Figma',
  'n8n',
  'Make',
  'Zapier',
  'Hotmart',
  'Kiwify',
  'Stripe',
  'HubSpot',
  'Google Workspace',
  'Airtable',
]
export const TONE_OPTIONS: readonly string[] = [
  'Direto',
  'Didático',
  'Bem-humorado',
  'Provocador',
  'Inspirador',
  'Técnico',
  'Próximo/amigo',
  'Sério/autoridade',
]
export const GOAL_OPTIONS: readonly string[] = ['Audiência', 'Autoridade', 'Leads', 'Vendas', 'Comunidade']
export const ALWAYS_DO_SUGGESTIONS: readonly string[] = [
  'Falar com exemplos reais',
  'Ir direto ao ponto nos 3 primeiros segundos',
  'Fechar com CTA',
  'Mostrar a tela',
]
export const NEVER_DO_SUGGESTIONS: readonly string[] = [
  'Palavrão',
  'Prometer resultado garantido',
  'Clickbait sem entregar',
  'Falar mal de concorrente',
  'Jargão sem explicar',
]

export const MARKET_LABELS: Record<Market, string> = { b2c: 'B2C', b2b: 'B2B', both: 'Ambos' }
export const CTA_KIND_LABELS: Record<CtaKind, string> = {
  link_bio: 'Link na bio',
  dm_keyword: 'DM/palavra-chave',
  site: 'Site',
  whatsapp: 'WhatsApp',
  follow: 'Seguir',
}
export const STAGE_LABELS: Record<Stage, string> = {
  starting: 'Começando',
  growing: 'Crescendo',
  scaling: 'Escalando',
  established: 'Consolidado',
}
export const WEEKLY_VIDEOS_LABELS: Record<WeeklyVideos, string> = {
  '1': '1 por semana',
  '2-3': '2–3 por semana',
  '4-6': '4–6 por semana',
  daily: 'Todo dia',
}

const text = (max: number) => z.string().max(max).nullable()
const list = (max: number) => z.array(z.string().max(BUSINESS_LIMITS.item)).max(max)
const optionList = (max: number, options: readonly string[]) =>
  list(max).describe(`Opções: ${options.join(', ')}. Use a grafia da opção; outro valor é aceito como texto livre.`)

/** Patch parcial: só as chaves enviadas mudam; `null` limpa texto e enum. */
export const BusinessProfilePatch = z
  .object({
    niche: text(BUSINESS_LIMITS.niche),
    what_you_do: text(BUSINESS_LIMITS.what_you_do),
    market: z.enum(MARKETS).nullable(),
    offers: optionList(BUSINESS_LIMITS.offers, OFFER_OPTIONS),
    cta_kind: z.enum(CTA_KINDS).nullable(),
    cta_detail: text(BUSINESS_LIMITS.cta_detail),
    publish_platforms: optionList(BUSINESS_LIMITS.publish_platforms, PUBLISH_PLATFORM_OPTIONS),
    tools: optionList(BUSINESS_LIMITS.tools, TOOL_OPTIONS),
    audience: text(BUSINESS_LIMITS.audience),
    pains: list(BUSINESS_LIMITS.pains),
    desires: list(BUSINESS_LIMITS.desires),
    pillars: list(BUSINESS_LIMITS.pillars),
    tones: optionList(BUSINESS_LIMITS.tones, TONE_OPTIONS),
    goals: optionList(BUSINESS_LIMITS.goals, GOAL_OPTIONS),
    always_do: list(BUSINESS_LIMITS.always_do),
    never_do: list(BUSINESS_LIMITS.never_do),
    stage: z.enum(STAGES).nullable(),
    weekly_videos: z.enum(WEEKLY_VIDEOS).nullable(),
    current_situation: text(BUSINESS_LIMITS.current_situation),
    story: text(BUSINESS_LIMITS.story),
    voice_guide: text(BUSINESS_LIMITS.voice_guide).describe(
      'Guia de voz (markdown): como a pessoa fala. Gravar aqui marca como editado pela pessoa; `null` volta ao automático.',
    ),
  })
  .partial()
  .strict()
export type BusinessProfilePatch = z.infer<typeof BusinessProfilePatch>

export type BusinessProfile = {
  niche: string | null
  what_you_do: string | null
  market: Market | null
  offers: string[]
  cta_kind: CtaKind | null
  cta_detail: string | null
  publish_platforms: string[]
  tools: string[]
  audience: string | null
  pains: string[]
  desires: string[]
  pillars: string[]
  tones: string[]
  goals: string[]
  always_do: string[]
  never_do: string[]
  stage: Stage | null
  weekly_videos: WeeklyVideos | null
  current_situation: string | null
  story: string | null
  updated_at: string | null
  voice_guide: string | null
  voice_guide_source: VoiceGuideSource | null
  voice_guide_updated_at: string | null
}

export const EMPTY_BUSINESS_PROFILE: BusinessProfile = {
  niche: null,
  what_you_do: null,
  market: null,
  offers: [],
  cta_kind: null,
  cta_detail: null,
  publish_platforms: [],
  tools: [],
  audience: null,
  pains: [],
  desires: [],
  pillars: [],
  tones: [],
  goals: [],
  always_do: [],
  never_do: [],
  stage: null,
  weekly_videos: null,
  current_situation: null,
  story: null,
  updated_at: null,
  voice_guide: null,
  voice_guide_source: null,
  voice_guide_updated_at: null,
}

/** Listas com opções fixas: o valor igual a uma opção (ignorando caixa) vira a opção canônica. */
export const LIST_OPTIONS: Partial<Record<keyof BusinessProfilePatch, readonly string[]>> = {
  offers: OFFER_OPTIONS,
  publish_platforms: PUBLISH_PLATFORM_OPTIONS,
  tools: TOOL_OPTIONS,
  tones: TONE_OPTIONS,
  goals: GOAL_OPTIONS,
}

function canonical(options: readonly string[] | undefined, s: string): string {
  const k = s.toLowerCase()
  return options?.find((o) => o.toLowerCase() === k) ?? s
}

/**
 * Apara textos (vazio vira `null`) e listas (sem vazios, sem repetidos ignorando caixa; fica o primeiro). Nas
 * listas com opções fixas, o item igual a uma opção ignorando caixa vira a opção; o resto fica como veio.
 */
export function normalizePatch(p: BusinessProfilePatch): BusinessProfilePatch {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(p)) {
    if (typeof value === 'string') out[key] = value.trim() || null
    else if (Array.isArray(value)) {
      const seen = new Set<string>()
      const options = LIST_OPTIONS[key as keyof BusinessProfilePatch]
      out[key] = value
        .map((s: string) => canonical(options, s.trim()))
        .filter((s) => {
          const k = s.toLowerCase()
          if (!s || seen.has(k)) return false
          seen.add(k)
          return true
        })
    } else if (value !== undefined) out[key] = value
  }
  return out as BusinessProfilePatch
}

/** O tipo de CTA tem detalhe (palavra-chave, link, número)? "Seguir" não tem: o detalhe antigo fica no banco, mas não vale. */
export function ctaUsesDetail(kind: CtaKind): boolean {
  return kind !== 'follow'
}

/** Detalhe do CTA que vale para o tipo atual (sem tipo, o detalhe sozinho ainda vale); aparado, `null` se vazio. */
function effectiveCtaDetail(p: BusinessProfile): string | null {
  if (p.cta_kind && !ctaUsesDetail(p.cta_kind)) return null
  return p.cta_detail?.trim() || null
}

export function isBusinessProfileFilled(p: BusinessProfile): boolean {
  return Boolean(p.what_you_do?.trim() && p.audience?.trim())
}

/** Chaves que não contam como "a pessoa preencheu" (o guia de voz pode ser automático). */
const NOT_BUSINESS_FIELDS = new Set(['niche', 'updated_at', 'voice_guide', 'voice_guide_source', 'voice_guide_updated_at'])

/** Algum campo do negócio preenchido (fora `niche`, `updated_at` e o guia de voz); texto só com espaços não conta. */
export function hasAnyBusinessField(p: BusinessProfile): boolean {
  return Object.entries(p).some(([key, v]) => {
    if (NOT_BUSINESS_FIELDS.has(key)) return false
    return Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v.trim() !== ''
  })
}

/** Resumo de um parágrafo (o que faz, público, tom e CTA preenchidos); `null` se nenhum deles está. */
export function businessProfileSummary(p: BusinessProfile): string | null {
  const detail = effectiveCtaDetail(p)
  const cta = p.cta_kind ? (detail ? `${CTA_KIND_LABELS[p.cta_kind]} (${detail})` : CTA_KIND_LABELS[p.cta_kind]) : detail
  const fields: [string, string | null | undefined][] = [
    ['Faz', p.what_you_do],
    ['Público', p.audience],
    ['Tom', p.tones.join(', ')],
    ['CTA', cta],
  ]
  const parts = fields
    .map(([label, v]) => [label, v?.trim().replace(/[.\s]+$/, '')] as const)
    .filter(([, v]) => Boolean(v))
    .map(([label, v]) => `${label}: ${v}.`)
  return parts.length > 0 ? parts.join(' ') : null
}

/** Markdown com os campos preenchidos, para o MCP e os prompts da pesquisa. */
export function businessProfileToText(p: BusinessProfile): string {
  const sections: [string, (string | null)[]][] = [
    [
      'Negócio',
      [
        line('Nicho', p.niche),
        line('O que faz', p.what_you_do),
        line('Mercado', p.market && MARKET_LABELS[p.market]),
        line('Oferta', p.offers.join(', ')),
        line('CTA principal', [p.cta_kind && CTA_KIND_LABELS[p.cta_kind], effectiveCtaDetail(p)].filter(Boolean).join(': ')),
        line('Publica em', p.publish_platforms.join(', ')),
        line('Ferramentas', p.tools.join(', ')),
      ],
    ],
    [
      'Público',
      [
        line('Quem é', p.audience),
        line('Dores', p.pains.join('; ')),
        line('Desejos', p.desires.join('; ')),
        line('Pilares de conteúdo', p.pillars.join('; ')),
      ],
    ],
    [
      'Voz',
      [
        line('Tom', p.tones.join(', ')),
        line('Objetivo do conteúdo', p.goals.join(', ')),
        line('Sempre fazer', p.always_do.join('; ')),
        line('Nunca fazer', p.never_do.join('; ')),
      ],
    ],
    [
      'Momento',
      [
        line('Fase', p.stage && STAGE_LABELS[p.stage]),
        line('Vídeos por semana', p.weekly_videos && WEEKLY_VIDEOS_LABELS[p.weekly_videos]),
        line('Situação atual', p.current_situation),
        line('História e diferencial', p.story),
      ],
    ],
  ]
  const blocks = sections
    .map(([title, lines]) => ({ title, lines: lines.filter((l): l is string => l !== null) }))
    .filter((s) => s.lines.length > 0)
    .map((s) => `## ${s.title}\n${s.lines.join('\n')}`)
  const guide = p.voice_guide?.trim()
  if (guide) blocks.push(`## Guia de voz\n${guide}`)
  return blocks.length > 0 ? blocks.join('\n\n') : 'Perfil de negócio não preenchido.'
}

function line(label: string, value: string | null | undefined): string | null {
  const v = value?.trim()
  return v ? `- ${label}: ${v}` : null
}
