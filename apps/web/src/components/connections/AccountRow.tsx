'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Badge, Metric, OriginBadge, PlatformIcon, Progress, type BadgeTone } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { jobErrorLabel, LABELS, type AccountStatus, type JobKind, type JobStatus } from '@/lib/labels'
import { accountLabel } from '@/lib/platform'
import type { AccountListItem } from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { ProfileHoverCard } from './ProfileHoverCard'

/** O que a linha precisa do job: o ativo (Realtime) ou o último da conta. */
export type RowJob = {
  kind: JobKind
  status: JobStatus
  progress: number
  total: number | null
  error: string | null
  created_at: string
  finished_at: string | null
}

const statusTone: Record<AccountStatus, BadgeTone> = { active: 'success', not_found: 'error', paused: 'neutral' }

export function isActiveJob(status: JobStatus): boolean {
  return status === 'queued' || status === 'running'
}

/** O job ativo vindo do Realtime vale mais que o último job lido com a conta. */
export function rowJob(account: AccountListItem, active?: JobRow): RowJob | null {
  if (active) return { ...active, error: null, finished_at: null }
  return account.job
}

/** "1 post" / "50 posts". */
export function postsText(n: number, suffix = ''): string {
  return `${n} ${n === 1 ? 'post' : 'posts'}${suffix ? ` ${n === 1 ? suffix : `${suffix}s`}` : ''}`
}

export function StatusCell({ account, job }: { account: AccountListItem; job: RowJob | null }) {
  const collecting = job !== null && isActiveJob(job.status)
  let detail: string
  if (collecting) detail = formatRelative(job.created_at)
  else if (job?.status === 'failed') detail = `falhou ${formatRelative(job.finished_at ?? job.created_at)}`
  else if (account.last_synced_at) detail = `sincronizado ${formatRelative(account.last_synced_at)}`
  else detail = 'aguardando a primeira coleta'
  return (
    <div className="flex w-37.5 shrink-0 flex-col items-start gap-1.5">
      {collecting ? (
        <Badge tone="info" size="sm">
          Coletando
        </Badge>
      ) : (
        <Badge tone={statusTone[account.status]} size="sm">
          {LABELS.accountStatus[account.status]}
        </Badge>
      )}
      <span className="text-caption text-text-tertiary">{detail}</span>
    </div>
  )
}

function JobCell({ job, handle }: { job: RowJob | null; handle: string }) {
  if (!job) {
    return <p className="min-w-0 flex-1 text-caption text-text-tertiary">Nenhuma coleta ainda</p>
  }
  const failed = job.status === 'failed'
  const label = `${LABELS.jobKind[job.kind]} · ${LABELS.jobStatus[job.status]}`
  const value = failed ? jobErrorLabel(job.kind, job.error, true) : job.total === null ? null : `${job.progress} de ${job.total}`
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-start justify-between gap-3 text-caption">
        <span className="truncate text-text-secondary">{label}</span>
        {value && (
          <span className={cn('shrink-0', failed ? 'text-error' : 'font-mono text-text-primary')}>{value}</span>
        )}
      </div>
      <Progress
        variant="job"
        tone={failed ? 'error' : job.status === 'succeeded' ? 'success' : 'active'}
        // Falhou ou concluiu sem total: a barra cheia mostra só o desfecho.
        value={failed || (job.status === 'succeeded' && job.total === null) ? 1 : job.progress}
        max={failed || (job.status === 'succeeded' && job.total === null) ? 1 : job.total}
        label={`${label} ${handle}`}
      />
    </div>
  )
}

export type AccountRowProps = {
  account: AccountListItem
  /** Job ativo desta conta (Realtime), se houver. */
  activeJob?: JobRow
  /** Linha abaixo do @ (ex.: "Clínica Sorriso · 50 posts coletados"). */
  detail: string
  /** Clique no @ (ex.: Biblioteca filtrada pela conta). */
  href?: string
  /** Ações à direita (ex.: menu `…`). */
  actions?: ReactNode
}

/** Account Row: avatar, @ + origem, seguidores, status, progresso do job e ações. */
export function AccountRow({ account, activeJob, detail, href, actions }: AccountRowProps) {
  const job = rowJob(account, activeJob)
  const handle = accountLabel(account)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-border bg-surface px-4 py-3.5 md:flex-nowrap">
      <ProfileHoverCard
        account={account}
        avatarSize={40}
        className="order-1 grow basis-[calc(100%-3rem)] md:w-65 md:grow-0 md:basis-auto"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <PlatformIcon platform={account.platform} className="size-3.5 shrink-0 text-text-tertiary" />
            {href ? (
              <Link
                href={href}
                className="truncate rounded-xs text-body font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {handle}
              </Link>
            ) : (
              <span className="truncate text-body font-medium text-text-primary">{handle}</span>
            )}
            <OriginBadge origin={account.origin} originDetail={account.origin_detail} />
          </div>
          <span className="truncate text-caption text-text-secondary">{detail}</span>
        </div>
      </ProfileHoverCard>
      {actions && <div className="order-2 shrink-0 md:order-last">{actions}</div>}
      <div className="order-3 flex w-27.5 shrink-0 flex-col gap-0.5">
        <Metric
          value={account.followers}
          metric="views"
          nullHint="Aguardando a primeira coleta"
          className="text-body font-medium text-text-primary"
        />
        <span className="text-caption text-text-tertiary">seguidores</span>
      </div>
      <div className="order-4">
        <StatusCell account={account} job={job} />
      </div>
      <div className="order-5 flex min-w-0 basis-full md:basis-0 md:flex-1">
        <JobCell job={job} handle={accountLabel(account)} />
      </div>
    </li>
  )
}
