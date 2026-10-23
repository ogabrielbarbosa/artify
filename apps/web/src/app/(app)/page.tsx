'use client'

import { CircleAlert, Plus, Wrench } from 'lucide-react'
import Link from 'next/link'
import { Suspense, useMemo, useState } from 'react'
import { AccountSelect, type AccountOption } from '@/components/dashboard/AccountSelect'
import { FollowersChart } from '@/components/dashboard/FollowersChart'
import { InitialCollection } from '@/components/dashboard/InitialCollection'
import { MetricsRow } from '@/components/dashboard/MetricsRow'
import { OfficialMetrics, officialPanelAccount } from '@/components/dashboard/OfficialMetrics'
import { periodTexts } from '@/components/dashboard/Panel'
import { PostingHeatmap } from '@/components/dashboard/PostingHeatmap'
import { PostsPerformanceChart } from '@/components/dashboard/PostsPerformanceChart'
import { RecentOutliers } from '@/components/dashboard/RecentOutliers'
import { ResearchToday } from '@/components/dashboard/ResearchToday'
import { RivalsSummary } from '@/components/dashboard/RivalsSummary'
import { TopPosts } from '@/components/dashboard/TopPosts'
import { SetupChecklist } from '@/components/home/SetupChecklist'
import { PageHeader } from '@/components/shell/PageHeader'
import { PeriodSelect } from '@/components/shell/PeriodSelect'
import { PlatformSelect } from '@/components/shell/PlatformSelect'
import { Alert, Button, EmptyState, PLATFORM_ICON } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { formatRelative } from '@/lib/format'
import { libraryQueryString, type LibraryState } from '@/lib/library-url'
import { DEFAULT_PERIOD, periodRange, type PeriodValue } from '@/lib/period'
import { PLATFORM_LABEL, usePlatformFilter, usePlatforms, withPlatform, type Platform, type PlatformFilter } from '@/lib/platform'
import { useAccounts } from '@/lib/queries/connections'
import {
  useAudienceByPlatform,
  useDashboardSummary,
  useFollowersSeries,
  usePostingHeatmap,
  usePostsPerformance,
  useRecentOutliers,
  useRivalsSummary,
  useTopPosts,
} from '@/lib/queries/dashboard'
import { useActiveJobs } from '@/lib/queries/jobs'
import { usePostsRealtime } from '@/lib/queries/posts'
import { useDailyResearch } from '@/lib/queries/research'
import { useWorkspace } from '@/lib/workspace'

const libraryHref = (s: Partial<LibraryState> & Pick<LibraryState, 'tab'>) =>
  `/biblioteca?${libraryQueryString({ view: 'grid', format: [], tier: [], analysis: [], sort: 'recent', ...s })}`

const OUTLIERS_HREF = libraryHref({ tab: 'inspiracao', tier: ['viral', 'hit'], period: { preset: '30d' } })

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
  const accounts = useAccounts(ws.companyId)
  const own = ws.ownAccount

  // Com uma rede escolhida a conta própria é estritamente a daquela rede.
  let ownId = own?.id ?? null
  let ownHandle = own?.handle ?? ''
  if (own && platform) {
    if (!accounts.data) return null
    const row = accounts.data.find((a) => a.kind === 'own' && a.platform === platform)
    ownId = row?.id ?? null
    ownHandle = row?.handle ?? ''
  }

  if (ownId) {
    return <Dashboard ownId={ownId} ownHandle={ownHandle} period={period} onPeriodChange={setPeriod} platform={platform} />
  }
  // Sem conta própria (na rede escolhida ou, para o superadmin, numa company que não terminou o onboarding).
  const linkedin = platform === 'linkedin'
  const label = PLATFORM_LABEL[platform ?? 'instagram']
  return (
    <>
      <PageHeader
        title="Dashboard"
        actions={
          <>
            <PlatformSelect />
            <PeriodSelect value={period} onChange={setPeriod} />
          </>
        }
      />
      <div className="grid place-items-center px-4 py-16 md:px-8 md:py-40">
        <EmptyState
          className="max-w-160"
          icon={PLATFORM_ICON[platform ?? 'instagram']}
          title={linkedin ? `Conecte seu ${label}` : `Adicione seu ${label}`}
          description={
            linkedin
              ? 'Informe o link do seu perfil para ver seguidores, desempenho dos posts, outliers e o melhor horário para postar.'
              : 'Informe o @ da sua conta para ver seguidores, desempenho dos posts, outliers e o melhor horário para postar.'
          }
          action={
            <Button asChild icon={Plus}>
              <Link href="/conexoes">{linkedin ? `Conectar ${label}` : `Adicionar ${label}`}</Link>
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
  // `ownId` já é a conta própria da rede escolhida (ou a do cadastro, em "Todas").
  const ownRow = all.find((a) => a.id === ownId)
  const rivals = all.filter((a) => a.kind === 'rival' && (!platform || a.platform === platform))
  const options: AccountOption[] = [
    { id: ownId, handle: ownRow?.handle ?? ownHandle, avatarUrl: avatarUrl(ownRow?.avatar_path ?? null), own: true, platform: ownRow?.platform },
    ...rivals.map((r) => ({ id: r.id, handle: r.handle, avatarUrl: avatarUrl(r.avatar_path), own: false, platform: r.platform })),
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
  const research = useDailyResearch(companyId, null)
  // C2: painel oficial do Instagram só com a pessoa própria escolhida e a rede "Todas" ou Instagram.
  const officialAccountId = officialPanelAccount(all, platform, isOwn)
  const followerDays = new Set((followers.data ?? []).map((p) => p.day)).size

  // LinkedIn não tem views: o ranking é o do score de engajamento (mesmo critério da Biblioteca "outlier").
  const topSort = platform === 'linkedin' ? 'outlier' : 'views'
  const topMetric = platform === 'linkedin' ? 'engajamento' : 'views'
  const topHref = withPlatform(
    libraryHref(isOwn ? { tab: 'meus', period, sort: topSort } : { tab: 'inspiracao', accountId, period, sort: topSort }),
    platform,
  )
  const topDescription = isOwn
    ? `Seus 5 posts com mais ${topMetric} ${texts.inSpan}`
    : `Os 5 posts de @${current.handle} com mais ${topMetric} ${texts.inSpan}`
  const showPlatform = platform === null && (companyPlatforms?.length ?? 0) > 1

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
            <PlatformSelect />
            <AccountSelect options={options} value={accountId} onChange={setSelected} showPlatform={showPlatform} />
            <PeriodSelect value={period} onChange={onPeriodChange} />
          </>
        }
      />
      <div className="flex flex-col gap-6 px-4 pt-3 pb-10 md:gap-8 md:px-8 md:pt-7">
        <SetupChecklist />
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

        {officialAccountId && <OfficialMetrics companyId={companyId} accountId={officialAccountId} range={range} />}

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

        <TopPosts posts={top.data} loading={top.isPending || collecting} description={topDescription} href={topHref} showPlatform={showPlatform} />
        <RecentOutliers posts={outliers.data} loading={outliers.isPending} href={withPlatform(OUTLIERS_HREF, platform)} showPlatform={showPlatform} />

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
          <RivalsSummary
            rivals={rivalsSummary.data}
            loading={rivalsSummary.isPending}
            selectedId={isOwn ? null : accountId}
            onSelect={selectRival}
            showPlatform={showPlatform}
          />
          <ResearchToday research={research.data} loading={research.isPending} />
        </div>
      </div>
    </>
  )
}
