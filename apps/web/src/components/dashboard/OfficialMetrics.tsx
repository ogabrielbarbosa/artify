'use client'

import Link from 'next/link'
import { MetricCard, PLATFORM_ICON, Skeleton } from '@/components/ui'
import { formatRelative } from '@/lib/format'
import { formatWatch } from '@/lib/official'
import type { Platform, PlatformFilter } from '@/lib/platform'
import { useOfficialSummary, type DashboardRange } from '@/lib/queries/dashboard'
import { useNetworks } from '@/lib/queries/networks'
import { Panel } from './Panel'

/**
 * Conta do painel oficial: a própria do Instagram, com a pessoa própria escolhida e
 * a rede "Todas" ou Instagram. Senão `null` (painel escondido).
 */
export function officialPanelAccount(
  accounts: { id: string; kind: string; platform: Platform }[],
  platform: PlatformFilter,
  isOwn: boolean,
): string | null {
  if (!isOwn || platform === 'linkedin') return null
  return accounts.find((a) => a.kind === 'own' && a.platform === 'instagram')?.id ?? null
}

const CARD = 'min-w-0'
const Instagram = PLATFORM_ICON.instagram

/** Métricas oficiais do Instagram (C2): alcance, salvamentos, compartilhamentos, seguidores pelos posts e tempo assistido. */
export function OfficialMetrics({ companyId, accountId, range }: { companyId: string; accountId: string; range: DashboardRange }) {
  const networks = useNetworks(companyId)
  const summary = useOfficialSummary(companyId, accountId, range)
  const connected = (networks.data?.connections ?? []).some(
    (c) => c.platform === 'instagram' && c.status === 'active' && c.can_read_insights,
  )
  const s = summary.data
  const hasData = (s?.posts_with_data ?? 0) > 0

  if (networks.isPending || summary.isPending) {
    return (
      <Panel title="Instagram oficial">
        <Skeleton className="h-24 w-full" />
      </Panel>
    )
  }
  if (hasData && s) {
    return (
      <Panel
        title="Instagram oficial"
        description={`Instagram oficial · até 48h de atraso · atualizado ${s.last_captured_at ? formatRelative(s.last_captured_at) : '—'}`}
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <MetricCard label="Alcance" value={s.reach} className={CARD} />
          <MetricCard label="Salvamentos" value={s.saves} className={CARD} />
          <MetricCard label="Compartilhamentos" value={s.shares} className={CARD} />
          <MetricCard label="Seguidores pelos posts" value={s.follows} className={CARD} />
          <MetricCard
            label="Tempo médio assistido"
            value={s.median_avg_watch_ms}
            format={formatWatch}
            nullHint="Sem reels com tempo assistido no período"
            className={CARD}
          />
        </div>
      </Panel>
    )
  }
  if (!connected) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Instagram aria-hidden className="size-4" />
        <Link href="/conectar/redes" className="underline underline-offset-2 hover:text-text-primary">
          Conecte o Instagram para ver alcance, salvamentos e tempo assistido
        </Link>
      </p>
    )
  }
  return (
    <p className="flex items-center gap-2 text-sm text-text-secondary">
      <Instagram aria-hidden className="size-4" />
      Conectado. As métricas oficiais chegam na próxima coleta, às 4h.
    </p>
  )
}
