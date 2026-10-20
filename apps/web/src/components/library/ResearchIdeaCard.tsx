'use client'

import { ArrowUpRight, AtSign, GitFork, MessageSquareText, Newspaper, SquareKanban, type LucideIcon } from 'lucide-react'
import { Badge, Button, Tag } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { ARCHETYPE_LABELS, LABELS, type ResearchSource } from '@/lib/labels'
import type { WebDailyResearch, WebResearchSource } from '@/lib/queries/research'

export type ResearchIdea = WebDailyResearch['ideas'][number]

const SOURCE_ICON: Record<ResearchSource, LucideIcon> = {
  x: AtSign,
  reddit: MessageSquareText,
  github: GitFork,
  web: Newspaper,
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** A métrica que mais diz de cada fonte: curtidas no X, pontos no Reddit, estrelas do dia no GitHub. */
function mainMetric(s: WebResearchSource): string | null {
  const m = s.metrics
  if (s.source === 'x' && typeof m.likes === 'number') return `${formatCompact(m.likes)} curtidas`
  if (s.source === 'reddit' && typeof m.score === 'number') return `${formatCompact(m.score)} pontos`
  if (s.source === 'github' && typeof m.stars_today === 'number') return `+${formatCompact(m.stars_today)} estrelas hoje`
  return null
}

/** Fonte como link externo: ícone da fonte, título (ou @autor, ou o domínio) e a métrica principal. */
export function SourceLink({ source }: { source: WebResearchSource }) {
  const Icon = SOURCE_ICON[source.source]
  const label = source.title?.trim() || (source.author ? `@${source.author}` : hostname(source.url))
  const metric = mainMetric(source)
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`${LABELS.researchSource[source.source]}: ${label}`}
      className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-xs text-caption text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="sr-only">{LABELS.researchSource[source.source]}: </span>
      <span className="min-w-0 truncate">{label}</span>
      {metric && <span className="shrink-0 font-mono text-text-tertiary">· {metric}</span>}
      <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
    </a>
  )
}

/** Uma ideia do Top 10: número, título, selos, porquê, ângulo, fontes e "Criar card". */
export function ResearchIdeaCard({ idea, onCreate }: { idea: ResearchIdea; onCreate: () => void }) {
  const titleId = `ideia-${idea.id}`
  return (
    <article aria-labelledby={titleId} className="flex gap-4 border-b border-border p-5 last:border-b-0">
      <span className="w-6 shrink-0 pt-0.5 text-right font-mono text-sm font-medium text-text-tertiary">{idea.rank}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge size="sm" tone={idea.decision === 'make' ? 'success' : 'neutral'}>
            {LABELS.researchDecision[idea.decision]}
          </Badge>
          {idea.archetypes.map((a) =>
            ARCHETYPE_LABELS[a] ? (
              <Tag key={a} className="h-5 text-micro">
                {ARCHETYPE_LABELS[a]}
              </Tag>
            ) : null,
          )}
        </div>
        <h3 id={titleId} className="text-[15px] leading-snug font-medium text-text-primary">
          {idea.title}
        </h3>
        <dl className="grid gap-2 text-sm leading-normal md:grid-cols-2 md:gap-4">
          <div className="flex flex-col gap-0.5">
            <dt className="text-micro font-semibold tracking-wide text-text-tertiary uppercase">Por que é um vídeo</dt>
            <dd className="text-text-secondary">{idea.why}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-micro font-semibold tracking-wide text-text-tertiary uppercase">Ângulo sugerido</dt>
            <dd className="text-text-secondary">{idea.angle}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          {idea.sources.length > 0 && (
            <ul aria-label="Fontes" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
              {idea.sources.map((s, i) => (
                <li key={`${s.url}-${i}`} className="min-w-0">
                  <SourceLink source={s} />
                </li>
              ))}
            </ul>
          )}
          <Button variant="outline" size="sm" icon={SquareKanban} onClick={onCreate} className="ml-auto">
            Criar card
          </Button>
        </div>
      </div>
    </article>
  )
}
