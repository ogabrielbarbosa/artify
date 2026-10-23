import { z } from 'zod'

export type ResearchSource = 'x' | 'reddit' | 'web' | 'github'

/** Item coletado, ainda sem id de banco: `ref` (`x1`, `r2`, `w1`, `g3`) é como a avaliação aponta para ele. */
export type CollectedItem = {
  ref: string
  source: ResearchSource
  url: string
  title: string | null
  body: string | null
  author: string | null
  metrics: Record<string, number>
  publishedAt: Date | null
}

export type SourceStats = Record<ResearchSource, { count: number; error?: string }>

export type ResearchBusiness = {
  whatYouDo: string | null
  audience: string | null
  pains: string[]
  desires: string[]
  pillars: string[]
  goals: string[]
  neverDo: string[]
}

export type ResearchContext = {
  niche: string | null
  accounts: { platform: string; displayName: string | null; bio: string | null; category: string | null }[]
  topics: string[]
  recentIdeaTitles: string[]
  business: ResearchBusiness | null
  /** Brief de desempenho mais recente de cada rede (`content_brief`): o que funciona na conta. */
  briefs?: { platform: string; body: string }[]
  /** E — perguntas abertas do público (até 10, sem elogio, últimos 30 dias). */
  audienceQuestions?: { text: string; kind: string; mentions: number }[]
}

export const ResearchPlan = z.object({
  subreddits: z.array(z.string()).describe('4 a 6 comunidades onde gente real discute ferramentas e produtos do nicho, sem "r/"'),
  x_queries: z
    .array(
      z.object({
        archetype: z.number().int().min(1).max(8),
        query: z.string().describe('busca na sintaxe do X, com aspas e OR'),
      }),
    )
    .describe('10 a 14 buscas, cada uma ligada a um arquétipo'),
  web_queries: z.array(z.string()).describe('3 buscas de notícia do nicho com a data de hoje'),
  language_note: z.string().describe('uma frase sobre os idiomas escolhidos'),
})
export type ResearchPlan = z.infer<typeof ResearchPlan>
