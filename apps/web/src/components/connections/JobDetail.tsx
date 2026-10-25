'use client'

import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Braces, Copy, ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Drawer, OriginBadge, Progress, Segmented, Skeleton, type BadgeTone } from '@/components/ui'
import { AnalysisBadge, PostThumb } from '@/components/library/PostCard'
import { cn } from '@/lib/cn'
import { formatDayTime, formatElapsed } from '@/lib/format'
import {
  CANCELABLE_JOB_KINDS,
  FATE_LABELS,
  JOB_ITEM_KINDS,
  matchesFate,
  rawPreview,
  summarizeItems,
  type FateFilter,
  type JobItemFate,
} from '@/lib/job-items'
import { analysisErrorLabel, jobErrorLabel, LABELS, type JobStatus } from '@/lib/labels'
import { useActiveJobs } from '@/lib/queries/jobs'
import { jobDetailKey, jobItemsKey, useCancelJob, useJobDetail, useJobItems, type JobItemRow } from '@/lib/queries/job-detail'
import { useWorkspace } from '@/lib/workspace'

const statusTone: Record<JobStatus, BadgeTone> = {
  queued: 'neutral',
  running: 'info',
  succeeded: 'success',
  failed: 'error',
  canceled: 'neutral',
}

const fateTone: Record<JobItemFate, BadgeTone> = {
  new: 'success',
  existing: 'neutral',
  skipped_old: 'warning',
  skipped_pinned: 'warning',
}

const FILTERS: { value: FateFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'new', label: 'Novos' },
  { value: 'existing', label: 'Já existiam' },
  { value: 'skipped', label: 'Descartados' },
]

const RETENTION_DAYS = 30

/** I — detalhe de uma coleta (spec §5.2): status ao vivo, cancelar, itens e o bruto de cada um. */
export function JobDetail({ id }: { id: string }) {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  const detail = useJobDetail(companyId, id)
  const { jobs } = useActiveJobs(companyId)
  const live = jobs.find((j) => j.id === id)
  const job = detail.data
  const hasItems = job ? JOB_ITEM_KINDS.includes(job.kind) : false
  const items = useJobItems(companyId, id, hasItems)

  // O Realtime só traz os ativos: a cada avanço (ou quando o job sai da lista) relê o detalhe e os itens.
  const signal = live ? `${live.status}:${live.progress}:${live.total}` : 'off'
  const previous = useRef<string | null>(null)
  useEffect(() => {
    if (previous.current !== null && previous.current !== signal) {
      void qc.invalidateQueries({ queryKey: jobDetailKey(companyId, id) })
      void qc.invalidateQueries({ queryKey: jobItemsKey(companyId, id) })
    }
    previous.current = signal
  }, [signal, companyId, id, qc])

  if (detail.isPending) return <Skeleton className="h-40 w-full" />
  if (detail.isError) {
    return (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar esta coleta. Recarregue a página.
      </p>
    )
  }
  if (!job) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <p className="text-sm text-text-secondary">Coleta não encontrada.</p>
      </div>
    )
  }

  const status = live?.status ?? job.status
  const progress = live?.progress ?? job.progress
  const total = live ? live.total : job.total
  const active = status === 'queued' || status === 'running'
  const error = jobErrorLabel(job.kind, job.error)
  const duration =
    job.started_at && job.finished_at
      ? formatElapsed((new Date(job.finished_at).getTime() - new Date(job.started_at).getTime()) / 1000)
      : '—'

  return (
    <div className="flex flex-col gap-8">
      <BackLink />
      <section aria-labelledby="coleta-titulo" className="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="coleta-titulo" className="font-display text-[18px] font-medium text-text-primary">
            {LABELS.jobKind[job.kind]}
            {job.account ? ` · @${job.account.handle}` : ''}
          </h2>
          <Badge tone={statusTone[status]}>{LABELS.jobStatus[status]}</Badge>
        </div>
        {total !== null && (
          <Progress
            variant="job"
            tone={status === 'failed' ? 'error' : status === 'succeeded' ? 'success' : 'active'}
            value={progress}
            max={total}
            label="Progresso"
            showLabel
            valueText={`${progress} de ${total}`}
          />
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <Meta term="Origem">
            <OriginBadge origin={job.origin} originDetail={job.origin_detail} />
          </Meta>
          <Meta term="Início">{formatDayTime(job.started_at ?? job.created_at)}</Meta>
          <Meta term="Duração">{duration}</Meta>
          <Meta term="Erro">
            <span className={error ? 'text-error' : 'text-text-tertiary'} title={job.error ?? undefined}>
              {error ?? '—'}
            </span>
          </Meta>
        </dl>
        {status === 'canceled' && job.canceled_at && (
          <p className="text-sm text-text-secondary">Cancelada {formatDayTime(job.canceled_at)}.</p>
        )}
        {active && CANCELABLE_JOB_KINDS.includes(job.kind) && <CancelBox id={job.id} />}
      </section>

      {hasItems ? (
        <ItemsSection items={items} createdAt={job.created_at} />
      ) : (
        <p className="text-sm text-text-secondary">Esta coleta não guarda itens.</p>
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Link
      href="/conexoes/coletas"
      className="inline-flex w-fit items-center gap-1.5 rounded-xs text-sm text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ArrowLeft aria-hidden className="size-4" />
      Coletas
    </Link>
  )
}

function Meta({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-caption text-text-tertiary">{term}</dt>
      <dd className="min-w-0 text-text-secondary">{children}</dd>
    </div>
  )
}

/** Confirmação inline (sem `window.confirm`): o botão abre a pergunta; "Parar coleta" chama a api. */
function CancelBox({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false)
  const cancel = useCancelJob()
  if (!confirming) {
    return (
      <div>
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
          Cancelar coleta
        </Button>
      </div>
    )
  }
  return (
    <div role="group" aria-label="Confirmar cancelamento" className="flex flex-col gap-3 rounded-sm border border-border p-4">
      <p className="text-sm text-text-primary">
        Parar esta coleta? O que já veio fica; os posts sem análise ficam pendentes.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="destructive"
          size="sm"
          loading={cancel.isPending}
          onClick={() => cancel.mutate({ id }, { onSuccess: () => setConfirming(false) })}
        >
          Parar coleta
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={cancel.isPending}>
          Voltar
        </Button>
      </div>
      {cancel.isError && (
        <p role="alert" className="text-caption text-error">
          {cancel.error.code === 'not_cancelable'
            ? 'Esta coleta já terminou.'
            : 'Não deu para cancelar agora. Tente de novo.'}
        </p>
      )}
    </div>
  )
}

function ItemsSection({
  items,
  createdAt,
}: {
  items: ReturnType<typeof useJobItems>
  createdAt: string
}) {
  const [filter, setFilter] = useState<FateFilter>('all')
  const [open, setOpen] = useState<JobItemRow | null>(null)
  // Relógio lido uma vez (render puro): só decide o texto de "itens já saíram".
  const [now] = useState(() => Date.now())

  if (items.isPending) return <Skeleton className="h-24 w-full" />
  if (items.isError) {
    return (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar os itens. Recarregue a página.
      </p>
    )
  }
  const rows = items.data ?? []
  if (rows.length === 0) {
    const old = now - new Date(createdAt).getTime() > RETENTION_DAYS * 86_400_000
    return (
      <p className="text-sm text-text-secondary">
        {old ? `Os itens desta coleta já saíram (guardamos ${RETENTION_DAYS} dias).` : 'Nenhum item lido ainda.'}
      </p>
    )
  }
  const shown = rows.filter((r) => matchesFate(r.fate, filter))

  return (
    <section aria-labelledby="coleta-itens" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="coleta-itens" className="font-display text-[16px] font-medium text-text-primary">
            Itens
          </h2>
          <p className="text-caption text-text-tertiary">{summarizeItems(rows.map((r) => r.fate))}</p>
        </div>
        <Segmented label="Destino" options={FILTERS} value={filter} onValueChange={setFilter} />
      </div>
      <ul aria-label="Itens da coleta" className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
        {shown.map((item) => (
          <ItemRow key={item.id} item={item} onOpen={() => setOpen(item)} />
        ))}
      </ul>
      <Drawer open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title="Bruto do item">
        {open && <RawPanel item={open} />}
      </Drawer>
    </section>
  )
}

function ItemRow({ item, onOpen }: { item: JobItemRow; onOpen: () => void }) {
  const preview = rawPreview(item.raw)
  const caption = item.post?.caption ?? preview.caption
  const thumb = item.post?.thumbnail_url ?? preview.thumbnail
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <PostThumb src={thumb} className="size-12 shrink-0 rounded-xs" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="line-clamp-2 text-sm text-text-primary">{caption ?? item.external_id ?? 'Sem legenda'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={fateTone[item.fate]} size="sm">
            {FATE_LABELS[item.fate]}
          </Badge>
          {item.post && <AnalysisBadge status={item.post.analysis_status} />}
          {item.post?.analysis_status === 'failed' && (
            <span className="text-caption text-error">{analysisErrorLabel(item.post.analysis_error)}</span>
          )}
        </div>
      </div>
      <Button variant="ghost" size="sm" icon={Braces} onClick={onOpen} aria-label={`Ver bruto de ${item.external_id ?? 'item'}`}>
        Ver bruto
      </Button>
    </li>
  )
}

function RawPanel({ item }: { item: JobItemRow }) {
  const [copied, setCopied] = useState(false)
  const text = JSON.stringify(item.raw, null, 2)
  const url = item.post?.url ?? rawPreview(item.raw).url
  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-text-tertiary">
        {item.source === 'official' ? 'API oficial' : 'Apify'} · {item.external_id ?? 'sem id'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          icon={Copy}
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true))
          }}
        >
          {copied ? 'Copiado' : 'Copiar JSON'}
        </Button>
        {url && (
          <Button variant="ghost" size="sm" asChild>
            <a href={url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              Abrir na rede
            </a>
          </Button>
        )}
      </div>
      <pre
        aria-label="JSON do item"
        className={cn('overflow-x-auto rounded-sm bg-muted p-4 font-mono text-caption whitespace-pre text-text-secondary')}
      >
        {text}
      </pre>
    </div>
  )
}
