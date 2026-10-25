'use client'

import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { Collapsible } from 'radix-ui'
import { useState } from 'react'
import { Badge, OriginBadge, Skeleton, TBody, TCell, TH, THead, TRow, type BadgeTone } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDayTime, formatElapsed } from '@/lib/format'
import { jobErrorLabel, LABELS, type JobStatus } from '@/lib/labels'
import { JOB_HISTORY_LIMIT, useJobHistory, type JobHistoryItem } from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useIsMobile } from '@/lib/use-is-mobile'
import { useWorkspace } from '@/lib/workspace'

const statusTone: Record<JobStatus, BadgeTone> = {
  queued: 'neutral',
  running: 'info',
  succeeded: 'success',
  failed: 'error',
  canceled: 'neutral',
}

/** "@conta"; Reddit sem conta → "4 subreddits". */
function target(job: JobHistoryItem): string {
  if (job.account) return `@${job.account.handle}`
  if (job.kind === 'sync_reddit' && job.total !== null) return `${job.total} ${job.total === 1 ? 'subreddit' : 'subreddits'}`
  return '—'
}

function duration(job: JobHistoryItem): string {
  if (!job.started_at || !job.finished_at) return '—'
  return formatElapsed((new Date(job.finished_at).getTime() - new Date(job.started_at).getTime()) / 1000)
}

/** Histórico de coletas (mapa §6.5): últimos 50 jobs, recolhível; o progresso dos ativos vem do Realtime. */
export function JobHistory({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const history = useJobHistory(companyId)
  const [open, setOpen] = useState(true)
  const mobile = useIsMobile()
  const live = new Map(activeJobs.map((j) => [j.id, j]))
  const rows = (history.data ?? []).map((j) => {
    const a = live.get(j.id)
    return a ? { ...j, status: a.status, progress: a.progress, total: a.total } : j
  })

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} asChild>
      <section aria-labelledby="conexoes-historico" className="overflow-hidden rounded-md border border-border bg-surface">
        <h2 id="conexoes-historico">
          <Collapsible.Trigger className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <ChevronDown
              aria-hidden
              className={cn('size-4 shrink-0 text-text-secondary transition-transform', !open && '-rotate-90')}
            />
            <span className="font-display text-[16px] font-medium text-text-primary">Histórico de coletas</span>
            <span className="text-caption font-normal text-text-tertiary">Últimos {JOB_HISTORY_LIMIT} jobs</span>
          </Collapsible.Trigger>
        </h2>
        <Collapsible.Content className="border-t border-border">
          {history.isPending ? (
            <div className="p-5">
              <Skeleton className="h-24 w-full" />
            </div>
          ) : history.isError ? (
            <p role="alert" className="p-5 text-caption text-error">
              Não conseguimos carregar o histórico. Recarregue a página.
            </p>
          ) : rows.length === 0 ? (
            <p className="p-5 text-sm text-text-secondary">Nenhuma coleta ainda.</p>
          ) : mobile ? (
            <JobCards rows={rows} />
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-240 border-collapse text-left">
              <THead className="bg-transparent">
                <TRow>
                  <TH className="pl-5">Tipo</TH>
                  <TH>Conta</TH>
                  <TH>Status</TH>
                  <TH>Progresso</TH>
                  <TH>Origem</TH>
                  <TH>Início</TH>
                  <TH>Duração</TH>
                  <TH className="pr-5">Erro</TH>
                </TRow>
              </THead>
              <TBody>
                {rows.map((j) => {
                  const error = jobErrorLabel(j.kind, j.error)
                  return (
                    // I — a linha inteira abre o detalhe (o link do Tipo cobre a linha; foco pelo teclado nele).
                    <TRow key={j.id} className="relative hover:bg-accent-surface/50">
                      <TCell className="pl-5 whitespace-nowrap">
                        <Link
                          href={`/conexoes/coletas/${encodeURIComponent(j.id)}`}
                          className="rounded-xs outline-none after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          {LABELS.jobKind[j.kind]}
                        </Link>
                      </TCell>
                      <TCell className="whitespace-nowrap">{target(j)}</TCell>
                      <TCell>
                        <Badge tone={statusTone[j.status]}>{LABELS.jobStatus[j.status]}</Badge>
                      </TCell>
                      <TCell className="font-mono text-caption whitespace-nowrap text-text-secondary">
                        {j.total === null ? '—' : `${j.progress} de ${j.total}`}
                      </TCell>
                      <TCell>
                        <OriginBadge origin={j.origin} originDetail={j.origin_detail} />
                      </TCell>
                      <TCell className="text-sm whitespace-nowrap text-text-secondary">
                        {formatDayTime(j.started_at ?? j.created_at)}
                      </TCell>
                      <TCell className="text-sm whitespace-nowrap text-text-secondary">{duration(j)}</TCell>
                      <TCell className={cn('pr-5 text-sm', error ? 'text-error' : 'text-text-tertiary')} title={j.error ?? undefined}>
                        {error ?? '—'}
                      </TCell>
                    </TRow>
                  )
                })}
              </TBody>
              </table>
            </div>
          )}
        </Collapsible.Content>
      </section>
    </Collapsible.Root>
  )
}

/** No celular, um cartão por coleta (a tabela de 8 colunas não cabe); o cartão inteiro abre o detalhe. */
function JobCards({ rows }: { rows: JobHistoryItem[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {rows.map((j) => {
        const error = jobErrorLabel(j.kind, j.error)
        return (
          <li key={j.id} className="relative flex flex-col gap-2 px-4 py-3.5 active:bg-accent-surface/50">
            <div className="flex items-center gap-2">
              <Link
                href={`/conexoes/coletas/${encodeURIComponent(j.id)}`}
                className="min-w-0 flex-1 truncate rounded-xs text-body font-medium text-text-primary outline-none after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {LABELS.jobKind[j.kind]}
              </Link>
              <Badge tone={statusTone[j.status]}>{LABELS.jobStatus[j.status]}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-text-secondary">
              <span>{target(j)}</span>
              {j.total !== null && <span className="font-mono">{`${j.progress} de ${j.total}`}</span>}
              <span>{formatDayTime(j.started_at ?? j.created_at)}</span>
              <span>{duration(j)}</span>
              <OriginBadge origin={j.origin} originDetail={j.origin_detail} />
            </div>
            {error && <p className="text-caption text-error">{error}</p>}
          </li>
        )
      })}
    </ul>
  )
}
