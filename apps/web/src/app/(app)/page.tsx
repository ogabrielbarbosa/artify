'use client'

import { CircleAlert, Plus, Wrench } from 'lucide-react'
import Link from 'next/link'
import { Suspense, useMemo, useState } from 'react'
import { AccountSelect, type AccountOption } from '@/components/dashboard/AccountSelect'
import { FollowersChart } from '@/components/dashboard/FollowersChart'
import { InitialCollection } from '@/components/dashboard/InitialCollection'
import { MetricsRow } from '@/components/dashboard/MetricsRow'
import { periodTexts } from '@/components/dashboard/Panel'
import { PostingHeatmap } from '@/components/dashboard/PostingHeatmap'
import { PostsPerformanceChart } from '@/components/dashboard/PostsPerformanceChart'
import { RecentOutliers } from '@/components/dashboard/RecentOutliers'
import { RedditToday } from '@/components/dashboard/RedditToday'
import { RivalsSummary } from '@/components/dashboard/RivalsSummary'
import { TopPosts } from '@/components/dashboard/TopPosts'
import { PageHeader } from '@/components/shell/PageHeader'
import { PeriodSelect } from '@/components/shell/PeriodSelect'
import { Alert, Button, EmptyState, InstagramIcon } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { formatRelative } from '@/lib/format'
import { libraryQueryString, type LibraryState } from '@/lib/library-url'
import { DEFAULT_PERIOD, periodRange, type PeriodValue } from '@/lib/period'
import { usePlatformFilter, usePlatforms, withPlatform, type Platform, type PlatformFilter } from '@/lib/platform'
import { useAccounts } from '@/lib/queries/connections'
import {
  useAudienceByPlatform,
  useDashboardSummary,
  useFollowersSeries,
  usePostingHeatmap,
  usePostsPerformance,
  useRecentOutliers,
  useRedditToday,
  useRivalsSummary,
  useTopPosts,
} from '@/lib/queries/dashboard'
import { useActiveJobs } from '@/lib/queries/jobs'
import { usePostsRealtime } from '@/lib/queries/posts'
import { useWorkspace } from '@/lib/workspace'

const libraryHref = (s: Partial<LibraryState> & Pick<LibraryState, 'tab'>) =>
  `/biblioteca?${libraryQueryString({ view: 'grid', format: [], tier: [], analysis: [], sort: 'recent', ...s })}`

const OUTLIERS_HREF = libraryHref({ tab: 'rivais', tier: ['viral', 'hit'], period: { preset: '30d' } })

/** Dashboard (mapa §3). A rede vem do seletor global (`?rede=`), que pede um limite de Suspense. */
export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardRoute />
    </Suspense>
  )
}

function DashboardRoute() {
  const ws = useWorkspace()
  const platform = usePlatformFilter()
  const [period, setPeriod] = useState<PeriodValue>(DEFAULT_PERIOD)
  const own = ws.ownAccount

  if (own) {
    return <Dashboard ownId={own.id} ownHandle={own.handle} period={period} onPeriodChange={setPeriod} platform={platform} />
  }
  // Sem conta própria (superadmin numa company que não terminou o onboarding).
  return (
    <>
      <PageHeader title="Dashboard" actions={<PeriodSelect value={period} onChange={setPeriod} />} />
      <div className="grid place-items-center px-4 py-16 md:px-8 md:py-40">
        <EmptyState
          className="max-w-160"
          icon={InstagramIcon}
          title="Adicione seu Instagram"
          description="Informe o @ da sua conta para ver seguidores, desempenho dos posts, outliers e o melhor horário para postar."
          action={
            <Button asChild icon={Plus}>
              <Link href="/conexoes">Adicionar Instagram</Link>
            </Button>
          }
        />
      </div>
    </>
  )
}

function Dashboard({
  ownId,
  ownHandle,
  period,
  onPeriodChange,
  platform,
}: {
  ownId: string
  ownHandle: string
  period: PeriodValue
  onPeriodChange: (p: PeriodValue) => void
  platform: PlatformFilter
}) {
  const { companyId, ownAccount } = useWorkspace()
  // Calculado uma vez por período: as chaves de cache usam as datas.
  const range = useMemo(() => periodRange(period), [period])
  const texts = periodTexts(period)
  const [selected, setSelected] = useState<string | null>(null)
  usePostsRealtime(companyId)

  const accounts = useAccounts(companyId)
  const all = accounts.data ?? []
  // Na rede escolhida, a conta própria é a daquela rede (ou a do cadastro, em "Todas").
  const ownRow = (platform ? all.find((a) => a.kind === 'own' && a.platform === platform) : undefined) ?? all.find((a) => a.id === ownId)
  const rivals = all.filter((a) => a.kind === 'rival' && (!platform || a.platform === platform))
  const options: AccountOption[] = [
    { id: ownId, handle: ownRow?.handle ?? ownHandle, avatarUrl: avatarUrl(ownRow?.avatar_path ?? null), own: true },
    ...rivals.map((r) => ({ id: r.id, handle: r.handle, avatarUrl: avatarUrl(r.avatar_path), own: false })),
  ]
  const current = options.find((o) => o.id === selected) ?? options[0]!
  const accountId = current.id
  const isOwn = current.own

  // Contas da pessoa escolhida (uma por rede): é o escopo das funções do dashboard.
  const creatorId = all.find((a) => a.id === accountId)?.creator_id ?? null
  const scope = all.filter(
    (a) => (a.id === accountId || (creatorId !== null && a.creator_id === creatorId)) && (!platform || a.platform === platform),
  )
  const scopeIds = scope.map((a) => a.id)
  const scopePlatforms = [...new Set(scope.map((a) => a.platform))] as Platform[]
  const { data: companyPlatforms } = usePlatforms()
  const showAudience = !platform && scopePlatforms.length > 1 && (companyPlatforms?.length ?? 0) > 1
  const audience = useAudienceByPlatform(companyId, accountId, range, showAudience ? scopePlatforms : [])

  const ownIds = new Set(all.filter((a) => a.kind === 'own').map((a) => a.id).concat(ownId))
  const { jobs } = useActiveJobs(companyId)
  const ingest = jobs.find((j) => j.kind === 'ingest_account' && j.account_id && ownIds.has(j.account_id))
  const collecting = isOwn && Boolean(ingest)
  const ownStatus = ownRow?.status ?? ownAccount?.status
  const failedAt = ownRow?.job?.status === 'failed' ? (ownRow.job.finished_at ?? ownRow.job.created_at) : null

  const summary = useDashboardSummary(companyId, accountId, range, platform)
  const followers = useFollowersSeries(companyId, accountId, range, platform)
  const performance = usePostsPerformance(companyId, scopeIds, range, platform)
  const top = useTopPosts(companyId, scopeIds, range, platform)
  const outliers = useRecentOutliers(companyId, platform)
  const heatmap = usePostingHeatmap(companyId, accountId, range, platform)
  const rivalsSummary = useRivalsSummary(companyId, range, platform)
  const reddit = useRedditToday(companyId)
  const followerDays = new Set((followers.data ?? []).map((p) => p.day)).size

  const topHref = withPlatform(
    libraryHref(isOwn ? { tab: 'meus', period, sort: 'views' } : { tab: 'rivais', accountId, period, sort: 'views' }),
    platform,
  )
  const topDescription = isOwn
    ? `Seus 5 posts com mais views ${texts.inSpan}`
    : `Os 5 posts de @${current.handle} com mais views ${texts.inSpan}`

  const selectRival = (id: string) => {
    setSelected(id)
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        actions={
          <>
            <AccountSelect options={options} value={accountId} onChange={setSelected} />
            <PeriodSelect value={period} onChange={onPeriodChange} />
          </>
        }
      />
      <div className="flex flex-col gap-6 px-4 pt-3 pb-10 md:gap-8 md:px-8 md:pt-7">
        {ownStatus === 'not_found' && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title={`Não encontramos @${ownRow?.handle ?? ownHandle} ou a conta é privada`}
            description={`${failedAt ? `A coleta falhou ${formatRelative(failedAt)}.` : 'A coleta falhou.'} Confira o @ ou deixe a conta pública para continuarmos.`}
            action={
              <Button asChild size="sm" icon={Wrench}>
                <Link href="/conexoes">Corrigir</Link>
              </Button>
            }
          />
        )}
        {collecting && ingest && <InitialCollection job={ingest} />}

        <MetricsRow
          summary={summary.data}
          loading={summary.isPending || (showAudience && audience.isPending)}
          collecting={collecting}
          comparison={texts.comparison}
          followerPoints={followerDays}
          platform={platform}
          audience={showAudience ? audience.data : undefined}
        />

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
          <FollowersChart
            points={followers.data}
            loading={followers.isPending}
            followersNow={summary.data?.followers_now ?? null}
            followersStart={summary.data?.followers_start ?? null}
            span={texts.span}
          />
          <PostingHeatmap cells={heatmap.data} loading={heatmap.isPending} handle={current.handle} own={isOwn} />
        </div>

        <PostsPerformanceChart posts={performance.data} loading={performance.isPending} />

        <TopPosts posts={top.data} loading={top.isPending || collecting} description={topDescription} href={topHref} />
        <RecentOutliers posts={outliers.data} loading={outliers.isPending} href={withPlatform(OUTLIERS_HREF, platform)} />

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
          <RivalsSummary
            rivals={rivalsSummary.data}
            loading={rivalsSummary.isPending}
            selectedId={isOwn ? null : accountId}
            onSelect={selectRival}
          />
          <RedditToday posts={reddit.data} loading={reddit.isPending} />
        </div>
      </div>
    </>
  )
}
