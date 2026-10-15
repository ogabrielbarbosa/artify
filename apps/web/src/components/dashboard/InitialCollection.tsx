'use client'

import { CircleCheck, CircleDashed, LoaderCircle } from 'lucide-react'
import { Progress } from '@/components/ui'
import type { JobRow } from '@/lib/queries/jobs'

/**
 * Coleta inicial da conta própria em andamento (mapa §3): banner com o progresso do job
 * `ingest_account`; os blocos abaixo vão aparecendo conforme os posts chegam.
 */
export function InitialCollection({ job }: { job: JobRow }) {
  const total = job.total
  const counted = total !== null
  const pct = counted && total > 0 ? Math.round((job.progress / total) * 100) : null
  const count = counted ? `${job.progress} de ${total}` : null
  return (
    <section
      aria-label="Coleta inicial"
      className="flex flex-col gap-4 rounded-lg border border-brand-border bg-linear-to-br from-brand/6 to-transparent p-5 md:p-7"
    >
      <div className="flex items-start gap-4">
        <span className="hidden size-10 shrink-0 place-items-center rounded-md bg-brand-muted md:grid">
          <LoaderCircle aria-hidden className="size-5 animate-spin text-brand" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="font-display text-body-lg font-medium text-text-primary md:text-h3">
            {count ? `Estamos coletando e analisando seus posts — ${count}` : 'Estamos coletando seus posts'}
          </h2>
          <p className="text-sm text-text-secondary">
            Os blocos aparecem conforme os dados chegam. Você pode continuar usando o autor.ai enquanto isso.
          </p>
        </div>
        {pct !== null && <span className="shrink-0 font-mono text-sm text-brand">{pct}%</span>}
      </div>
      <Progress value={job.progress} max={total} label="Progresso da coleta inicial" />
      <ul className="flex flex-wrap items-center gap-x-6 gap-y-2 text-caption">
        <li className="inline-flex items-center gap-1.5 text-text-primary">
          {counted ? (
            <CircleCheck aria-hidden className="size-3.5 text-success" />
          ) : (
            <LoaderCircle aria-hidden className="size-3.5 animate-spin text-brand" />
          )}
          {counted ? 'Perfil coletado' : 'Coletando perfil'}
        </li>
        <li className={counted ? 'inline-flex items-center gap-1.5 text-text-primary' : 'inline-flex items-center gap-1.5 text-text-tertiary'}>
          {counted ? (
            <LoaderCircle aria-hidden className="size-3.5 animate-spin text-brand" />
          ) : (
            <CircleDashed aria-hidden className="size-3.5" />
          )}
          Analisando posts{count ? ` · ${count}` : ''}
        </li>
        <li className="inline-flex items-center gap-1.5 text-text-tertiary">
          <CircleDashed aria-hidden className="size-3.5" />
          Calculando outliers
        </li>
      </ul>
    </section>
  )
}
