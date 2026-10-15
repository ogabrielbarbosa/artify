'use client'

import { Skeleton } from '@/components/ui'
import { formatDateTime } from '@/lib/format'
import { adminActionLabel } from '@/lib/labels'
import { useAdminLog } from '@/lib/queries/admin'

/** Log de acessos (mapa §9): data, company, ação e quem entrou; mais recentes primeiro. */
export function AccessLog({ limit }: { limit: number }) {
  const log = useAdminLog(limit)

  if (log.isPending) return <Skeleton className="h-32 w-full rounded-lg" />
  if (log.isError) return <p className="text-sm text-error">Não conseguimos carregar o log de acessos.</p>
  if (log.data.length === 0) return <p className="text-sm text-text-secondary">Nenhum acesso registrado ainda.</p>

  return (
    <ul aria-label="Log de acessos" className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
      {log.data.map((e) => (
        <li
          key={e.id}
          className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-6 gap-y-1 px-4 py-3 md:grid-cols-[140px_220px_minmax(0,1fr)_auto]"
        >
          <span className="font-mono text-caption text-text-secondary">{formatDateTime(e.created_at)}</span>
          <span className="min-w-0 truncate text-body text-text-primary">{e.company?.name ?? '—'}</span>
          <span className="col-span-2 text-body text-text-primary md:col-span-1">{adminActionLabel(e.action)}</span>
          <span className="col-span-2 min-w-0 truncate font-mono text-caption text-text-secondary md:col-span-1 md:text-right">
            {e.admin?.email ?? '—'}
          </span>
        </li>
      ))}
    </ul>
  )
}
