'use client'

import { Sparkles, Users, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { KnowledgeSection } from '@/components/connections/KnowledgeSection'
import { RivalsSection } from '@/components/connections/RivalsSection'
import { AnalyzeLinkField } from '@/components/library/AnalyzeLinkField'
import { DailyResearch } from '@/components/library/DailyResearch'
import { LibraryTabs } from '@/components/library/LibraryTabs'
import { PostFilterControls } from '@/components/library/PostFilters'
import { PostsView } from '@/components/library/PostsView'
import type { PendingLink } from '@/components/library/PostCard'
import { PageHeader } from '@/components/shell/PageHeader'
import { Button, Input, useToast, ViewToggle } from '@/components/ui'
import {
  formatsFor,
  isPostTab,
  libraryHref,
  libraryQueryString,
  parseLibraryState,
  rememberLibraryHref,
  TAB_KINDS,
  type BaseTab,
  type LibraryPage,
  type LibraryState,
} from '@/lib/library-url'
import { useRefreshOnJobChanges } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { usePostsRealtime } from '@/lib/queries/posts'
import { useWorkspace } from '@/lib/workspace'
import { readPlatform, withPlatform, type PlatformFilter } from '@/lib/platform'

const TITLE: Record<LibraryPage, string> = { meus: 'Meus posts', base: 'Base de conhecimento' }

/**
 * Meus posts (`/biblioteca`, só os posts próprios) e Base de conhecimento (`/base`: Pesquisa do dia,
 * Perfis, Conteúdos dos perfis e Artigos e PDFs). As abas de posts têm grade/tabela, filtros e seleção.
 * Estado na URL.
 */
export function LibraryScreen({ page }: { page: LibraryPage }) {
  return (
    // useSearchParams numa página estática pede um limite de Suspense.
    <Suspense fallback={null}>
      <Library page={page} />
    </Suspense>
  )
}

function Library({ page }: { page: LibraryPage }) {
  const router = useRouter()
  const params = useSearchParams()
  const { companyId } = useWorkspace()
  const { toast } = useToast()
  const platform = readPlatform(params)
  const state = useMemo(() => {
    const parsed = parseLibraryState(new URLSearchParams(params.toString()), page)
    // Formatos (e a ordem por views) que a rede do seletor não tem saem do filtro.
    const allowed = formatsFor(platform)
    return {
      ...parsed,
      format: parsed.format.filter((f) => allowed.includes(f)),
      sort: platform === 'linkedin' && parsed.sort === 'views' ? 'outlier' : parsed.sort,
    } satisfies LibraryState
  }, [params, platform, page])
  const { jobs } = useActiveJobs(companyId)
  useRefreshOnJobChanges(companyId, jobs)
  const [pending, setPending] = useState<PendingLink[]>([])
  const [searchUnavailable, setSearchUnavailable] = useState(false)
  usePostsRealtime(companyId)
  // O detalhe do post volta para esta aba com estes filtros.
  useEffect(() => {
    if (isPostTab(state.tab)) rememberLibraryHref(withPlatform(libraryHref(state), platform))
  }, [state, platform])

  // `nextPlatform` ausente mantém a rede; `null` volta para Todas (o popover de filtros troca a rede).
  const update = useCallback(
    (patch: Partial<LibraryState>, nextPlatform: PlatformFilter = platform) => {
      router.replace(withPlatform(libraryHref({ ...state, ...patch }), nextPlatform), { scroll: false })
    },
    [router, state, platform],
  )
  // A conta, a busca e o dia são da aba; o resto dos filtros vai junto.
  const changeTab = (tab: BaseTab) => update({ tab, accountId: undefined, q: undefined, day: undefined })

  const removePending = useCallback((jobId: string) => setPending((list) => list.filter((l) => l.jobId !== jobId)), [])
  const onFound = useCallback(
    (jobId: string) => {
      removePending(jobId)
      toast({
        title: 'Post encontrado',
        description: 'Ele aparece em Meus posts, se for seu, ou em Base de conhecimento → Conteúdos dos perfis.',
        tone: 'success',
      })
    },
    [removePending, toast],
  )

  const onSearchUnavailable = useCallback(() => {
    setSearchUnavailable(true)
    update({ q: undefined })
  }, [update])

  const kinds = isPostTab(state.tab) ? TAB_KINDS[state.tab] : null

  return (
    <>
      <PageHeader title={TITLE[page]} actions={state.tab === 'conteudos' ? <ManageRivals /> : undefined} />
      <div className="flex flex-col gap-5 px-4 pb-12 md:px-8">
        {state.tab !== 'meus' && <LibraryTabs value={state.tab} onChange={changeTab} />}

        {state.tab === 'pesquisa' ? (
          <DailyResearch day={state.day} onDay={(day) => update({ day })} />
        ) : state.tab === 'perfis' ? (
          <RivalsSection activeJobs={jobs} />
        ) : state.tab === 'artigos' || kinds === null ? (
          <KnowledgeSection activeJobs={jobs} />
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
                <ViewToggle value={state.view} onValueChange={(view) => update({ view })} className="ml-auto shrink-0 max-md:hidden" />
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
      <Link href="/base?aba=perfis">
        <Users aria-hidden />
        Gerenciar perfis de inspiração
      </Link>
    </Button>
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
