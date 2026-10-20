'use client'

import { Badge, Skeleton } from '@/components/ui'
import { formatDay } from '@/lib/format'
import { LABELS } from '@/lib/labels'
import { saoPauloToday, type WebDailyResearch } from '@/lib/queries/research'
import { Panel, SeeAll } from './Panel'

const TOP = 3

/** Pesquisa do dia: as 3 primeiras ideias do Top 10 de hoje (ou do último dia com pesquisa). */
export function ResearchToday({
  research,
  loading,
  className,
}: {
  research: WebDailyResearch | null | undefined
  loading: boolean
  className?: string
}) {
  const ideas = (research?.ideas ?? []).slice(0, TOP)
  const stale = research && research.date !== saoPauloToday() ? formatDay(`${research.date}T12:00:00Z`) : null
  return (
    <Panel
      title="Pesquisa do dia"
      description={stale ? `Ainda não há pesquisa de hoje. Mostrando a de ${stale}.` : 'As 3 primeiras ideias de hoje'}
      aside={<SeeAll href="/biblioteca?aba=pesquisa" />}
      className={className}
    >
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : !research ? (
        <p className="py-8 text-center text-sm text-text-secondary">Nenhuma pesquisa ainda</p>
      ) : ideas.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-secondary">Nada que valha vídeo neste dia</p>
      ) : (
        <ul className="flex flex-col">
          {ideas.map((i) => (
            <li key={i.id} className="flex items-start gap-3 border-b border-border py-3.5 first:pt-0 last:border-b-0 last:pb-0">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-border bg-muted font-mono text-sm font-medium text-text-primary">
                {i.rank}
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="line-clamp-2 text-sm font-medium text-text-primary">{i.title}</span>
                <span className="line-clamp-2 text-caption text-text-tertiary">{i.why}</span>
                <Badge size="sm" tone={i.decision === 'make' ? 'success' : 'neutral'} className="w-fit">
                  {LABELS.researchDecision[i.decision]}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
