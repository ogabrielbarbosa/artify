'use client'

import { ChevronDown, ChevronLeft, ChevronRight, Settings, Telescope } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Alert, Button, EmptyState, Modal, ModalClose, Segmented, Skeleton, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDay } from '@/lib/format'
import { CARD_FORMATS, LABELS, researchErrorLabel, type CardFormat, type PlatformName, type ResearchSource } from '@/lib/labels'
import { PLATFORMS, usePlatformFilter } from '@/lib/platform'
import { useCreateCardFromSource } from '@/lib/queries/posts'
import {
  saoPauloToday,
  useActiveResearchJob,
  useDailyResearch,
  useHasResearchContext,
  useResearchRealtime,
  useRunResearch,
  type ResearchJob,
  type WebDailyResearch,
} from '@/lib/queries/research'
import { useWorkspace } from '@/lib/workspace'
import { AudienceQuestions } from './AudienceQuestions'
import { ResearchIdeaCard, SourceLink, type ResearchIdea } from './ResearchIdeaCard'

/** Ordem das fontes no cabeçalho. */
const SOURCE_ORDER: ResearchSource[] = ['x', 'reddit', 'github', 'web']

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "Fontes: X 80 · Reddit 31 · GitHub 35 · Notícias 10 → 10 ideias · 2 repetidas filtradas". */
export function sourcesSummary(r: WebDailyResearch): string {
  const parts = SOURCE_ORDER.flatMap((s) => {
    const stat = r.run.source_stats[s]
    if (!stat) return []
    return [stat.error ? `${LABELS.researchSource[s]}: falhou` : `${LABELS.researchSource[s]} ${stat.count}`]
  })
  let text = `Fontes: ${parts.join(' · ')} → ${plural(r.ideas.length, 'ideia', 'ideias')}`
  if (r.run.skipped_repeats > 0) text += ` · ${plural(r.run.skipped_repeats, 'repetida filtrada', 'repetidas filtradas')}`
  return text
}

/** `YYYY-MM-DD` → "Hoje", "Ontem" ou "18 out". */
function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoje'
  const yesterday = new Date(`${today}T12:00:00Z`)
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  if (date === yesterday.toISOString().slice(0, 10)) return 'Ontem'
  // Meio-dia UTC é o mesmo dia em São Paulo.
  return formatDay(`${date}T12:00:00Z`)
}

const shortDay = (date: string) => formatDay(`${date}T12:00:00Z`)

function RunButton({ job }: { job: ResearchJob | null | undefined }) {
  const run = useRunResearch()
  const { toast } = useToast()
  const busy = run.isPending || job?.status === 'queued' || job?.status === 'running'
  return (
    <Button
      variant="outline"
      icon={Telescope}
      disabled={busy}
      onClick={() =>
        run.mutate(undefined, {
          onSuccess: ({ alreadyRunning }) =>
            toast({ title: alreadyRunning ? 'A pesquisa já está rodando' : 'Pesquisa iniciada', description: 'Leva alguns minutos.', tone: 'success' }),
          onError: () => toast({ title: 'Não deu para pesquisar agora', description: 'Tente de novo em instantes.', tone: 'error' }),
        })
      }
    >
      {busy ? 'Pesquisando…' : 'Pesquisar agora'}
    </Button>
  )
}

function DayNav({ research, onDay }: { research: WebDailyResearch; onDay: (day: string) => void }) {
  const today = saoPauloToday()
  const { previous_date: prev, next_date: next } = research
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" aria-label="Dia anterior" disabled={!prev} onClick={() => prev && onDay(prev)}>
        <ChevronLeft aria-hidden />
      </Button>
      <span className="min-w-16 text-center font-display text-h3 font-medium text-text-primary">
        {dayLabel(research.date, today)}
      </span>
      <Button variant="ghost" size="icon-sm" aria-label="Próximo dia" disabled={!next} onClick={() => next && onDay(next)}>
        <ChevronRight aria-hidden />
      </Button>
    </div>
  )
}

function AlsoNoted({ items }: { items: WebDailyResearch['also_noted'] }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <section className="rounded-lg border border-border bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="tambem-notado"
        onClick={() => setOpen((o) => !o)}
        className="flex h-12 w-full cursor-pointer items-center gap-2 rounded-lg px-5 text-left text-body font-medium text-text-primary outline-none hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ChevronDown aria-hidden className={cn('size-4 text-text-secondary transition-transform', !open && '-rotate-90')} />
        Também notado
        <span className="text-caption font-normal text-text-tertiary">{items.length}</span>
      </button>
      {open && (
        <ul id="tambem-notado" className="flex flex-col border-t border-border">
          {items.map((n, i) => (
            <li key={`${n.title}-${i}`} className="flex flex-col gap-1.5 border-b border-border px-5 py-3 last:border-b-0">
              <span className="text-sm font-medium text-text-primary">{n.title}</span>
              <span className="text-caption text-text-secondary">{n.skip_reason}</span>
              {n.sources.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {n.sources.map((s, j) => (
                    <SourceLink key={`${s.url}-${j}`} source={s} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** "Criar card" a partir de uma ideia: escolhe a rede e o formato (o mesmo par do "Adaptar") e cria. */
/** O que vira card: uma ideia da pesquisa do dia ou uma pergunta do público (E). */
export type CardSeed = { key: string; title: string; research?: string; sourceResearchIdeaId?: string }

export function CreateCardDialog({
  seed,
  onOpenChange,
  onCreated,
}: {
  seed: CardSeed | null
  onOpenChange: (open: boolean) => void
  onCreated?: (card: { id: string }) => Promise<void> | void
}) {
  const router = useRouter()
  const { toast } = useToast()
  const create = useCreateCardFromSource()
  // A ideia não tem rede: começa pela do seletor global (Instagram em "Todas").
  const initial = usePlatformFilter() ?? 'instagram'
  const [platform, setPlatform] = useState<PlatformName>(initial)
  const [format, setFormat] = useState<CardFormat>(CARD_FORMATS[initial][0]!)

  function changePlatform(next: PlatformName) {
    setPlatform(next)
    setFormat(CARD_FORMATS[next][0]!)
  }

  async function submit() {
    if (!seed) return
    try {
      const base = { title: seed.title, platform, format, ...(seed.research ? { research: seed.research } : {}) }
      const card = await create.mutateAsync(
        seed.sourceResearchIdeaId ? { ...base, sourceResearchIdeaId: seed.sourceResearchIdeaId } : base,
      )
      await onCreated?.(card)
      router.push(`/pipeline?card=${encodeURIComponent(card.id)}`)
    } catch {
      toast({ title: 'Não deu para criar o card', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  return (
    <Modal
      open={seed !== null}
      onOpenChange={onOpenChange}
      title="Criar card"
      description={seed ? `Um card em Ideia com o título "${seed.title}".` : undefined}
      footer={
        <>
          <ModalClose asChild>
            <Button variant="outline">Cancelar</Button>
          </ModalClose>
          <Button loading={create.isPending} onClick={() => void submit()}>
            Criar card
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-body font-medium text-text-primary">Rede</span>
          <Segmented
            label="Rede"
            value={platform}
            onValueChange={changePlatform}
            options={PLATFORMS.map((p) => ({ value: p, label: LABELS.platform[p] }))}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-body font-medium text-text-primary">Formato</span>
          <Segmented
            label="Formato"
            value={format}
            onValueChange={setFormat}
            options={CARD_FORMATS[platform].map((f) => ({ value: f, label: LABELS.cardFormat[f] }))}
          />
        </div>
      </div>
    </Modal>
  )
}

/** Aba Pesquisa do dia: o Top 10 de ideias de um dia (`day` ausente = hoje), com navegação entre os dias. */
export function DailyResearch({ day, onDay }: { day?: string; onDay: (day: string) => void }) {
  const { companyId, niche } = useWorkspace()
  useResearchRealtime(companyId)
  const research = useDailyResearch(companyId, day ?? null)
  const job = useActiveResearchJob(companyId)
  const hasNiche = Boolean(niche?.trim())
  // Sem nicho, o que libera a pesquisa é a bio da conta própria ou um post próprio analisado.
  const context = useHasResearchContext(companyId)
  const [creating, setCreating] = useState<ResearchIdea | null>(null)
  const data = research.data

  // O erro só vale se o job que falhou é mais novo que a pesquisa na tela.
  // Sem pesquisa e sem contexto o estado vazio já pede o nicho: o aviso do job `no_context` repetiria.
  const noContextFailure = job.data?.status === 'failed' && job.data.error === 'no_context'
  const contextPending = !hasNiche && context.isPending
  const canResearch = hasNiche || (context.data === true && !noContextFailure)
  const needsNiche = !research.isPending && !research.isError && !data && !contextPending && !canResearch
  const failed =
    !needsNiche && job.data?.status === 'failed' && (!data || new Date(job.data.created_at) > new Date(data.run.created_at))
      ? job.data
      : null

  let body
  if (research.isPending || (!data && contextPending)) body = <Skeleton className="h-64 w-full rounded-lg" />
  else if (research.isError) {
    body = (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar a pesquisa do dia. Recarregue a página.
      </p>
    )
  } else if (!data) {
    body = canResearch ? (
      <EmptyState
        icon={Telescope}
        title="A primeira pesquisa sai amanhã às 4h — ou pesquise agora"
        description="Todo dia às 4h olhamos X, Reddit, GitHub e notícias do seu nicho e separamos as 10 ideias que valem vídeo."
        action={<RunButton job={job.data} />}
      />
    ) : (
      <EmptyState
        icon={Settings}
        title="Preencha o nicho em Configurações"
        description="A pesquisa do dia procura ideias a partir do seu nicho."
        action={
          <Button asChild>
            <Link href="/configuracoes">
              <Settings aria-hidden />
              Ir para Configurações
            </Link>
          </Button>
        }
      />
    )
  } else {
    body = (
      <div className="flex flex-col gap-4">
        {data.requested_date && (
          <p className="text-sm text-text-secondary">
            {data.requested_date === saoPauloToday()
              ? `Ainda não há pesquisa de hoje. Mostrando a de ${shortDay(data.date)}.`
              : `Não houve pesquisa em ${shortDay(data.requested_date)}. Mostrando a de ${shortDay(data.date)}.`}
          </p>
        )}
        {data.ideas.length === 0 ? (
          <EmptyState
            icon={Telescope}
            title={data.date === saoPauloToday() ? 'Nada que valha vídeo hoje' : 'Nada que valha vídeo neste dia'}
            description="Olhamos as fontes e nada passou no filtro. Veja o que ficou de fora em Também notado."
          />
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-surface">
            {data.ideas.map((i) => (
              <ResearchIdeaCard key={i.id} idea={i} onCreate={() => setCreating(i)} />
            ))}
          </div>
        )}
        <AlsoNoted items={data.also_noted} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {data && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <DayNav research={data} onDay={onDay} />
          {/* No celular o resumo das fontes desce para a linha de baixo, inteira. */}
          <p className="min-w-0 flex-1 text-sm text-text-tertiary max-sm:order-last max-sm:basis-full">{sourcesSummary(data)}</p>
          <RunButton job={job.data} />
        </div>
      )}
      {failed && <Alert tone="error" title="A última pesquisa falhou" description={researchErrorLabel(failed.error)} />}
      {/* E — perguntas do público: coluna direita no desktop, abaixo das ideias no celular. */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">{body}</div>
        <AudienceQuestions companyId={companyId} />
      </div>
      {/* `key`: cada ideia abre o seletor do zero, na rede do seletor global. */}
      <CreateCardDialog
        key={creating?.id ?? 'none'}
        seed={creating ? { key: creating.id, title: creating.title, sourceResearchIdeaId: creating.id } : null}
        onOpenChange={(open) => !open && setCreating(null)}
      />
    </div>
  )
}
