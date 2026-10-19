'use client'

import { useQueryClient } from '@tanstack/react-query'
import { Clock, RefreshCw, Sparkles, Users, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AnalyzeLinkField } from '@/components/library/AnalyzeLinkField'
import { LibraryTabs } from '@/components/library/LibraryTabs'
import { PostFilterControls } from '@/components/library/PostFilters'
import { PostsView } from '@/components/library/PostsView'
import { RedditList } from '@/components/library/RedditList'
import type { PendingLink } from '@/components/library/PostCard'
import { PageHeader } from '@/components/shell/PageHeader'
import { Button, Input, useToast, ViewToggle } from '@/components/ui'
import { formatDayTime } from '@/lib/format'
import { formatsFor, libraryQueryString, parseLibraryState, rememberLibraryQuery, TAB_KINDS, type LibraryState, type LibraryTab } from '@/lib/library-url'
import { subredditsKey, useSyncReddit } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { redditPostsKey, useLastRedditSync, usePostsRealtime } from '@/lib/queries/posts'
import { useWorkspace } from '@/lib/workspace'
import { readPlatform, withPlatform, type PlatformFilter } from '@/lib/platform'

/** Biblioteca (mapa §4): abas de posts (grade/tabela, filtros, seleção) e Reddit. Estado na URL. */
export default function BibliotecaPage() {
  return (
    // useSearchParams numa página estática pede um limite de Suspense.
    <Suspense fallback={null}>
      <Biblioteca />
    </Suspense>
  )
}

function Biblioteca() {
  const router = useRouter()
  const params = useSearchParams()
  const { companyId } = useWorkspace()
  const { toast } = useToast()
  const platform = readPlatform(params)
  const state = useMemo(() => {
    const parsed = parseLibraryState(new URLSearchParams(params.toString()))
    // Formatos (e a ordem por views) que a rede do seletor não tem saem do filtro.
    const allowed = formatsFor(platform)
    return {
      ...parsed,
      format: parsed.format.filter((f) => allowed.includes(f)),
      sort: platform === 'linkedin' && parsed.sort === 'views' ? 'outlier' : parsed.sort,
    } satisfies LibraryState
  }, [params, platform])
  const { jobs } = useActiveJobs(companyId)
  const [pending, setPending] = useState<PendingLink[]>([])
  const [searchUnavailable, setSearchUnavailable] = useState(false)
  usePostsRealtime(companyId)
  useRefreshRedditOnSync(companyId, jobs)
  // O detalhe do post volta para esta aba com estes filtros.
  useEffect(() => rememberLibraryQuery(withPlatform(`?${libraryQueryString(state)}`, platform).slice(1)), [state, platform])

  // `nextPlatform` ausente mantém a rede; `null` volta para Todas (o popover de filtros troca a rede).
  const update = useCallback(
    (patch: Partial<LibraryState>, nextPlatform: PlatformFilter = platform) => {
      router.replace(withPlatform(`/biblioteca?${libraryQueryString({ ...state, ...patch })}`, nextPlatform), { scroll: false })
    },
    [router, state, platform],
  )
  // A conta e a busca são da aba; o resto dos filtros vai junto.
  const changeTab = (tab: LibraryTab) => update({ tab, accountId: undefined, q: undefined })

  const removePending = useCallback((jobId: string) => setPending((list) => list.filter((l) => l.jobId !== jobId)), [])
  const onFound = useCallback(
    (jobId: string) => {
      removePending(jobId)
      toast({ title: 'Post encontrado', description: 'Ele aparece em Perfis de inspiração (ou em Meus posts, se for seu).', tone: 'success' })
    },
    [removePending, toast],
  )

  const onSearchUnavailable = useCallback(() => {
    setSearchUnavailable(true)
    update({ q: undefined })
  }, [update])

  const isReddit = state.tab === 'reddit'
  const kinds = state.tab === 'reddit' ? null : TAB_KINDS[state.tab]

  return (
    <>
      <PageHeader title="Biblioteca" actions={isReddit ? <RedditHeaderActions /> : <ManageRivals />} />
      <div className="flex flex-col gap-5 px-4 pb-12 md:px-8">
        <LibraryTabs value={state.tab} onChange={changeTab} />

        {kinds === null ? (
          <RedditList state={state} onChange={update} />
        ) : (
          <>
            {/*
              Uma linha só: a busca ocupa o espaço livre (e encolhe quando o campo de link abre);
              à direita, colar link, conta, filtros e a vista.
            */}
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <SearchField
                key={state.q ?? ''}
                value={state.q}
                unavailable={searchUnavailable}
                onSearch={(q) => update({ q })}
              />
              {/* No celular a busca ocupa a linha e o resto fica junto embaixo, sem quebrar. */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-none sm:flex-nowrap">
                <AnalyzeLinkField
                  processing={pending.length}
                  onStarted={(link) =>
                    setPending((list) => [{ ...link, startedAt: new Date().toISOString() }, ...list])
                  }
                />
                {/* A busca semântica não usa os filtros: enquanto ela vale, eles saem da barra. */}
                {!state.q && <PostFilterControls state={state} kinds={kinds} platform={platform} onChange={update} />}
                <ViewToggle value={state.view} onValueChange={(view) => update({ view })} className="ml-auto shrink-0" />
              </div>
            </div>
            <PostsView
              key={libraryQueryString({ ...state, view: 'grid' })}
              state={state}
              kinds={kinds}
              onChange={update}
              pending={pending}
              activeJobs={jobs}
              onFound={onFound}
              onDismissPending={removePending}
              onSearchUnavailable={onSearchUnavailable}
            />
          </>
        )}
      </div>
    </>
  )
}

function ManageRivals() {
  return (
    <Button variant="outline" asChild>
      <Link href="/conexoes">
        <Users aria-hidden />
        Gerenciar perfis de inspiração
      </Link>
    </Button>
  )
}

function RedditHeaderActions() {
  const { companyId } = useWorkspace()
  const { toast } = useToast()
  const last = useLastRedditSync(companyId)
  const sync = useSyncReddit()
  return (
    <>
      {last.data && (
        <span className="inline-flex items-center gap-1.5 text-caption text-text-tertiary">
          <Clock aria-hidden className="size-3.5" />
          Última coleta: {formatDayTime(last.data)}
        </span>
      )}
      <Button
        variant="outline"
        icon={RefreshCw}
        loading={sync.isPending}
        onClick={() =>
          sync.mutate(undefined, {
            onSuccess: () => toast({ title: 'Coleta do Reddit iniciada', tone: 'success' }),
            onError: () =>
              toast({ title: 'Não deu para atualizar agora', description: 'Tente de novo em instantes.', tone: 'error' }),
          })
        }
      >
        Atualizar agora
      </Button>
    </>
  )
}

/** Busca semântica: Enter aplica (vai para a URL); sem Gemini no servidor fica desabilitada. */
function SearchField({
  value,
  unavailable,
  onSearch,
}: {
  value?: string
  unavailable: boolean
  onSearch: (q?: string) => void
}) {
  const [draft, setDraft] = useState(value ?? '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(draft.trim() || undefined)
  }
  return (
    <form role="search" onSubmit={submit} className="w-full min-w-0 sm:w-auto sm:min-w-40 sm:flex-1">
      <Input
        type="search"
        icon={Sparkles}
        aria-label="Busca semântica"
        placeholder="Buscar — ex.: hooks sobre medo de dentista"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        disabled={unavailable}
        helper={unavailable ? 'Busca indisponível' : undefined}
        className="rounded-pill"
        trailing={
          value ? (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => onSearch(undefined)}
              className="cursor-pointer rounded-xs text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X aria-hidden className="size-4" />
            </button>
          ) : undefined
        }
      />
    </form>
  )
}

/** Quando uma coleta do Reddit termina, recarrega os posts, os subreddits e a "última coleta". */
function useRefreshRedditOnSync(companyId: string, jobs: { id: string; kind: string }[]) {
  const qc = useQueryClient()
  const previous = useRef<Set<string>>(new Set())
  const ids = jobs
    .filter((j) => j.kind === 'sync_reddit')
    .map((j) => j.id)
    .sort()
    .join(',')
  useEffect(() => {
    const current = new Set(ids ? ids.split(',') : [])
    const finished = [...previous.current].some((id) => !current.has(id))
    previous.current = current
    if (!finished) return
    void qc.invalidateQueries({ queryKey: redditPostsKey(companyId) })
    void qc.invalidateQueries({ queryKey: subredditsKey(companyId) })
    void qc.invalidateQueries({ queryKey: ['jobs', 'last-reddit', companyId] })
  }, [ids, companyId, qc])
}
