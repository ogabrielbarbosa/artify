import { LoaderCircle } from 'lucide-react'
import Link from 'next/link'
import { Progress } from '@/components/ui'
import { LABELS } from '@/lib/labels'
import type { JobRow } from '@/lib/queries/jobs'

const MAX_ITEMS = 3

function describe(job: JobRow): { title: string; count: string } {
  const title = job.account ? `${LABELS.jobKind[job.kind]} @${job.account.handle}` : LABELS.jobKind[job.kind]
  const count = job.total === null ? LABELS.jobStatus[job.status] : `${job.progress} de ${job.total}`
  return { title, count }
}

/**
 * Job Indicator: flutuante no canto inferior direito, um item por job ativo
 * ("Coleta inicial @fulano — 12 de 50"); some sem jobs; clique → Conexões → Coletas.
 */
export function JobIndicator({ jobs }: { jobs: JobRow[] }) {
  if (jobs.length === 0) return null
  const shown = jobs.slice(0, MAX_ITEMS)
  const hidden = jobs.length - shown.length
  return (
    <Link
      href="/conexoes/coletas"
      className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 z-20 flex animate-toast-in flex-col gap-2.5 rounded-md border border-border-strong bg-popover p-3.5 shadow-job outline-none transition-colors hover:border-text-tertiary focus-visible:outline-2 focus-visible:outline-ring sm:left-auto sm:w-80 md:right-6 md:bottom-6"
    >
      <ul className="flex flex-col gap-3">
        {shown.map((job) => {
          const { title, count } = describe(job)
          return (
            <li key={job.id} className="flex flex-col gap-2.5">
              <span className="sr-only">{`${title} — ${count}`}</span>
              <span aria-hidden className="flex items-center gap-2.5">
                <LoaderCircle className="size-3.5 shrink-0 animate-spin text-brand-lime" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">{title}</span>
                <span className="shrink-0 font-mono text-caption text-text-secondary">{count}</span>
              </span>
              <Progress variant="job" value={job.progress} max={job.total} label={title} />
            </li>
          )
        })}
      </ul>
      <span className="text-caption text-text-tertiary">
        {hidden > 0 ? `+${hidden} ${hidden === 1 ? 'coleta' : 'coletas'} em andamento · ver em Coletas` : 'Ver em Coletas'}
      </span>
    </Link>
  )
}
