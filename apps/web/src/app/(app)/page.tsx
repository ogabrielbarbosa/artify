'use client'

import { CircleAlert, Plus, Wrench } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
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
import { useAccounts } from '@/lib/queries/connections'
import {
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

/** Dashboard (mapa §3). */
export default function DashboardPage() {
  const ws = useWorkspace()
  const [period, setPeriod] = useState<PeriodValue>(DEFAULT_PERIOD)
  const own = ws.ownAccount

  if (own) return <Dashboard ownId={own.id} ownHandle={own.handle} period={period} onPeriodChange={setPeriod} />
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
}: {
  ownId: string
  ownHandle: string
  period: PeriodValue
  onPeriodChange: (p: PeriodValue) => void
}) {
  const { companyId, ownAccount } = useWorkspace()
  // Calculado uma vez por período: as chaves de cache usam as datas.
  const range = useMemo(() => periodRange(period), [period])
  const texts = periodTexts(period)
  const [selected, setSelected] = useState<string | null>(null)
  usePostsRealtime(companyId)

  const accounts = useAccounts(companyId)
  const ownRow = accounts.data?.find((a) => a.id === ownId)
  const rivals = (accounts.data ?? []).filter((a) => a.kind === 'rival')
  const options: AccountOption[] = [
    { id: ownId, handle: ownRow?.handle ?? ownHandle, avatarUrl: avatarUrl(ownRow?.avatar_path ?? null), own: true },
    ...rivals.map((r) => ({ id: r.id, handle: r.handle, avatarUrl: avatarUrl(r.avatar_path), own: false })),
  ]
  const current = options.find((o) => o.id === selected) ?? options[0]!
  const accountId = current.id
  const isOwn = current.own

  const { jobs } = useActiveJobs(companyId)
  const ingest = jobs.find((j) => j.kind === 'ingest_account' && j.account_id === ownId)
  const collecting = isOwn && Boolean(ingest)
  const ownStatus = ownRow?.status ?? ownAccount?.status
  const failedAt = ownRow?.job?.status === 'failed' ? (ownRow.job.finished_at ?? ownRow.job.created_at) : null

  const summary = useDashboardSummary(companyId, accountId, range)
  const followers = useFollowersSeries(companyId, accountId, range)
  const performance = usePostsPerformance(companyId, accountId, range)
  const top = useTopPosts(companyId, accountId, range)
  const outliers = useRecentOutliers(companyId)
  const heatmap = usePostingHeatmap(companyId, accountId, range)
  const rivalsSummary = useRivalsSummary(companyId, range)
  const reddit = useRedditToday(companyId)

  const topHref = libraryHref(
    isOwn ? { tab: 'meus', period, sort: 'views' } : { tab: 'rivais', accountId, period, sort: 'views' },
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
          loading={summary.isPending}
          collecting={collecting}
          comparison={texts.comparison}
          followerPoints={followers.data?.length ?? 0}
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
        <RecentOutliers posts={outliers.data} loading={outliers.isPending} href={OUTLIERS_HREF} />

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
