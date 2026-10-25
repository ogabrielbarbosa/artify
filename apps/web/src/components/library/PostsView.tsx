'use client'

import { FileSearch, Plus, Users } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Button, EmptyState, Skeleton, useToast } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import type { LibraryState, PostKind } from '@/lib/library-url'
import { usePlatformFilter, usePlatforms, type PlatformFilter } from '@/lib/platform'
import type { JobRow } from '@/lib/queries/jobs'
import { isSearchUnavailable, usePosts, usePostSearch, useReanalyzePosts, type PostListItem } from '@/lib/queries/posts'
import { useIsMobile } from '@/lib/use-is-mobile'
import { useWorkspace } from '@/lib/workspace'
import { BulkActions } from './BulkActions'
import { DeletePostsDialog } from './DeletePostsDialog'
import { ProvisionalPostCard, type PendingLink } from './PostCard'
import { AppliedFiltersRow } from './PostFilters'
import { PostGrid } from './PostGrid'
import { PostTable } from './PostTable'

/** Estado vazio de cada aba, sem filtros (textos do mapa §4.1). */
function EmptyTab({ kinds }: { kinds: PostKind[] }) {
  if (!kinds.includes('own')) {
    return (
      <EmptyState
        icon={Users}
        title="Adicione um perfil de inspiração em Conexões"
        description="Os posts dos perfis que você acompanha e os que você analisou pelo link entram aqui."
        action={
          <Button asChild>
            <Link href="/conexoes">
              <Plus aria-hidden />
              Ir para Conexões
            </Link>
          </Button>
        }
      />
    )
  }
  return (
    <EmptyState
      title="Seus posts aparecem aqui depois da primeira coleta"
      description="Acompanhe o andamento em Conexões."
    />
  )
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4" aria-busy>
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-90 rounded-md" />
      ))}
    </div>
  )
}

const hasFilters = (s: LibraryState) =>
  Boolean(s.accountId || s.format.length || s.period || s.tier.length || s.analysis.length)

/**
 * Lista de posts de uma aba (mapa §4.1): filtros, grade ou tabela, seleção múltipla, busca e
 * os cards provisórios dos links em análise. A página remonta a lista quando os filtros mudam.
 */
export function PostsView({
  state,
  kinds,
  onChange,
  pending,
  activeJobs,
  onFound,
  onDismissPending,
  onSearchUnavailable,
}: {
  state: LibraryState
  kinds: PostKind[]
  onChange: (patch: Partial<LibraryState>, platform?: PlatformFilter) => void
  pending: PendingLink[]
  activeJobs: JobRow[]
  onFound: (jobId: string) => void
  onDismissPending: (jobId: string) => void
  onSearchUnavailable: () => void
}) {
  const { companyId } = useWorkspace()
  const { toast } = useToast()
  // No celular a tabela (≈1100 px) não cabe: fica a grade, mesmo com `?visao=tabela`.
  const mobile = useIsMobile()
  const platform = usePlatformFilter()
  const companyPlatforms = usePlatforms().data
  const showPlatform = platform === null && (companyPlatforms?.length ?? 0) > 1
  const filters = {
    kinds,
    platform,
    accountId: state.accountId,
    format: state.format,
    period: state.period,
    tier: state.tier,
    analysis: state.analysis,
    sort: state.sort,
  }
  const searching = Boolean(state.q)
  const list = usePosts(companyId, filters)
  const search = usePostSearch(state.q ?? '', kinds, platform)
  const reanalyze = useReanalyzePosts()
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const unavailable = isSearchUnavailable(search.error)
  useEffect(() => {
    if (unavailable) onSearchUnavailable()
  }, [unavailable, onSearchUnavailable])

  const posts: PostListItem[] = searching
    ? (search.data?.items ?? [])
    : (list.data?.pages.flatMap((p) => p.items) ?? [])
  const total = searching ? (search.data?.items.length ?? null) : (list.data?.pages[0]?.total ?? null)
  const loading = searching ? search.isPending : list.isPending
  const failed = searching ? search.isError && !unavailable : list.isError

  // Posts que somem (apagados por outro canal) saem da seleção.
  const selectedIds = posts.filter((p) => selected.has(p.id)).map((p) => p.id)
  const selectedSet = new Set(selectedIds)
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const selectAll = (on: boolean) => setSelected(on ? new Set(posts.map((p) => p.id)) : new Set())

  // Esc sai do modo seleção; menus e diálogos do Radix consomem o próprio Esc (defaultPrevented).
  const selecting = selectedIds.length > 0
  useEffect(() => {
    if (!selecting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setSelected(new Set())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selecting])

  // Menu ⋯ do card → Apagar. O id fica depois de fechar, para o título não mudar na animação.
  const [deleting, setDeleting] = useState<{ id: string; open: boolean } | null>(null)

  const retrying = new Set(reanalyze.isPending ? (reanalyze.variables?.postIds ?? []) : [])
  const retry = (id: string) =>
    reanalyze.mutate(
      { postIds: [id] },
      {
        onError: () =>
          toast({ title: 'Não deu para reanalisar agora', description: 'Tente de novo em instantes.', tone: 'error' }),
      },
    )

  const provisional =
    pending.length > 0
      ? pending.map((link) => (
          <ProvisionalPostCard
            key={link.jobId}
            link={link}
            activeJob={activeJobs.find((j) => j.id === link.jobId)}
            onFound={() => onFound(link.jobId)}
            onDismiss={() => onDismissPending(link.jobId)}
          />
        ))
      : null

  let body
  if (loading) body = <GridSkeleton />
  else if (failed) {
    body = (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar os posts. Recarregue a página.
      </p>
    )
  } else if (posts.length === 0 && !provisional) {
    if (searching) {
      body = (
        <EmptyState
          icon={FileSearch}
          title={`Nenhum post parecido com “${state.q}”`}
          description="A busca olha os posts já analisados desta aba."
          action={
            <Button variant="outline" onClick={() => onChange({ q: undefined })}>
              Limpar busca
            </Button>
          }
        />
      )
    } else if (hasFilters(state)) {
      body = (
        <EmptyState
          title="Nenhum post com esses filtros"
          action={
            <Button
              variant="outline"
              onClick={() => onChange({ accountId: undefined, format: [], period: undefined, tier: [], analysis: [] })}
            >
              Limpar filtros
            </Button>
          }
        />
      )
    } else body = <EmptyTab kinds={kinds} />
  } else if (state.view === 'table' && !mobile) {
    body = (
      <div className="flex flex-col gap-4">
        {provisional && <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">{provisional}</div>}
        {posts.length > 0 && (
          <PostTable
            posts={posts}
            sort={state.sort}
            selected={selectedSet}
            onToggle={toggle}
            onToggleAll={selectAll}
            showPlatform={showPlatform}
          />
        )}
      </div>
    )
  } else {
    body = (
      <PostGrid
        posts={posts}
        selected={selectedSet}
        onToggle={toggle}
        onDelete={(id) => setDeleting({ id, open: true })}
        onRetry={retry}
        retryingIds={retrying}
        leading={provisional}
        showPlatform={showPlatform}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {searching ? (
        <p className="text-sm text-text-secondary">
          {search.data ? `${formatCompact(search.data.items.length)} resultados para “${state.q}”` : `Buscando “${state.q}”…`}
          <span className="text-text-tertiary"> · por semelhança, nos posts analisados</span>
        </p>
      ) : (
        <AppliedFiltersRow state={state} platform={platform} total={total} onChange={onChange} />
      )}
      <BulkActions
        selected={selectedIds}
        total={total}
        allLoadedSelected={posts.length > 0 && selectedIds.length === posts.length}
        onSelectAll={() => selectAll(true)}
        onClear={() => setSelected(new Set())}
      />
      <DeletePostsDialog
        postIds={deleting ? [deleting.id] : []}
        open={deleting?.open ?? false}
        onOpenChange={(open) => setDeleting((d) => d && { ...d, open })}
        onDeleted={() => deleting && toggle(deleting.id, false)}
      />
      {body}
      {!searching && posts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-text-tertiary">
            Mostrando 1–{formatCompact(posts.length)}
            {total !== null ? ` de ${formatCompact(total)} ${total === 1 ? 'post' : 'posts'}` : ''}
          </span>
          {list.hasNextPage && (
            <Button variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Carregar mais
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
