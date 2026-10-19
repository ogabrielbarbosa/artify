'use client'

import Link from 'next/link'
import { Avatar, PlatformIcon, formatDelta, Metric, Skeleton, TBody, TCell, TH, TRow } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { cn } from '@/lib/cn'
import { variation, type RivalSummary } from '@/lib/queries/dashboard'
import { Panel } from './Panel'

/** Crescimento em % sobre os seguidores do início do período; nulo sem base. */
function growthPct(r: RivalSummary): number | null {
  if (r.followers === null || r.followers_growth === null) return null
  return variation(r.followers, r.followers - r.followers_growth)
}

/** Rivais em resumo: clicar num rival troca o seletor de conta do Dashboard. */
export function RivalsSummary({
  rivals,
  loading,
  selectedId,
  onSelect,
  showPlatform,
  className,
}: {
  rivals: RivalSummary[] | undefined
  loading: boolean
  selectedId: string | null
  onSelect: (accountId: string) => void
  /** Ícone da rede em cada linha (rede global em "Todas"). */
  showPlatform?: boolean
  className?: string
}) {
  const list = rivals ?? []
  // Instagram compara por views, LinkedIn por engajamento; misturadas, a coluna diz as duas.
  const metrics = new Set(list.map((r) => r.score_metric))
  const medianHeader =
    metrics.size > 1 ? 'Mediana de views ou engajamento' : metrics.has('engagement') ? 'Mediana de engajamento' : 'Mediana de views'
  return (
    <Panel title="Perfis de inspiração em resumo" description="Clique num perfil para ver o dashboard dele" className={className}>
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : list.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <p className="text-sm text-text-secondary">Nenhum perfil de inspiração ainda.</p>
          <Link href="/conexoes" className="text-sm font-medium text-text-primary underline-offset-4 hover:underline">
            Adicionar perfil de inspiração
          </Link>
        </div>
      ) : (
        <div className="-mx-5 overflow-x-auto md:-mx-6">
          <table aria-label="Perfis de inspiração em resumo" className="w-full min-w-120 border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <TH className="pl-5 md:pl-6">Conta</TH>
                <TH numeric>Seguidores</TH>
                <TH numeric>Crescimento</TH>
                <TH numeric>Posts</TH>
                <TH numeric className="pr-5 md:pr-6">
                  {medianHeader}
                </TH>
              </tr>
            </thead>
            <TBody>
              {list.map((r) => {
                const growth = growthPct(r)
                const handle = `@${r.handle}`
                return (
                  <TRow key={r.account_id} selected={r.account_id === selectedId}>
                    <TCell className="pl-5 md:pl-6">
                      <button
                        type="button"
                        onClick={() => onSelect(r.account_id)}
                        className="inline-flex cursor-pointer items-center gap-2.5 rounded-xs text-left text-body font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <span aria-hidden>
                          <Avatar name={r.display_name ?? r.handle} src={avatarUrl(r.avatar_path)} size={28} />
                        </span>
                        {showPlatform && <PlatformIcon platform={r.platform} className="size-3.5 text-text-secondary" />}
                        {handle}
                      </button>
                    </TCell>
                    <TCell numeric>
                      <Metric value={r.followers} metric="views" nullHint="Ainda sem coleta de seguidores" />
                    </TCell>
                    <TCell numeric className={cn(growth !== null && (growth < 0 ? 'text-error' : 'text-success'))}>
                      {growth === null ? (
                        <Metric value={null} metric="views" nullHint="Precisa de 2 coletas de seguidores" />
                      ) : (
                        formatDelta(growth)
                      )}
                    </TCell>
                    <TCell numeric>{r.posts}</TCell>
                    <TCell numeric className="pr-5 md:pr-6">
                      <Metric value={r.median_score_metric} metric="views" nullHint="Sem posts no período" />
                    </TCell>
                  </TRow>
                )
              })}
            </TBody>
          </table>
        </div>
      )}
    </Panel>
  )
}
