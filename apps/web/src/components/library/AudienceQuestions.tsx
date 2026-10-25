'use client'

import { ChevronDown, MessageCircleQuestion } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Badge, Button, Segmented, Skeleton, useToast, type BadgeTone } from '@/components/ui'
import { cn } from '@/lib/cn'
import { usePlatformFilter } from '@/lib/platform'
import {
  useAudienceQuestions,
  useAudienceRealtime,
  useAudienceState,
  useCollectComments,
  useUpdateAudienceQuestion,
  type AudienceFilter,
  type AudienceKind,
  type AudienceQuestion,
} from '@/lib/queries/audience'
import { CreateCardDialog, type CardSeed } from './DailyResearch'

const KIND: Record<AudienceKind, { label: string; tone: BadgeTone }> = {
  question: { label: 'Pergunta', tone: 'info' },
  request: { label: 'Pedido', tone: 'success' },
  objection: { label: 'Objeção', tone: 'warning' },
  praise: { label: 'Elogio', tone: 'neutral' },
}
const FILTERS: { value: AudienceFilter; label: string }[] = [
  { value: 'open', label: 'Abertas' },
  { value: 'used', label: 'Usadas' },
  { value: 'dismissed', label: 'Descartadas' },
  { value: 'praise', label: 'Elogios' },
]
const DM = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
const DMH = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`

/** Pesquisa da pergunta para o card: a pergunta e até 5 trechos do público (sem @ nem nome). */
export function questionResearch(q: AudienceQuestion): string {
  return [
    `**Pergunta do público** (${n(q.mentions, 'menção', 'menções')} nos comentários): ${q.text}`,
    '',
    ...q.examples.slice(0, 5).map((e) => `> ${e.excerpt}`),
  ].join('\n')
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="Perguntas do seu público" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 text-body font-semibold text-text-primary">
        <MessageCircleQuestion aria-hidden className="size-4" />
        Perguntas do seu público
      </h2>
      {children}
    </section>
  )
}

function Row({ q, onCreate }: { q: AudienceQuestion; onCreate: (q: AudienceQuestion) => void }) {
  const [open, setOpen] = useState(false)
  const update = useUpdateAudienceQuestion()
  const { toast } = useToast()
  const set = (status: 'open' | 'dismissed') =>
    update.mutate({ id: q.id, status }, { onError: () => toast({ title: 'Não deu para salvar', tone: 'error' }) })
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-2">
        <Badge size="sm" tone={KIND[q.kind].tone}>
          {KIND[q.kind].label}
        </Badge>
        <p className="min-w-0 flex-1 text-sm text-text-primary">{q.text}</p>
      </div>
      <p className="text-caption text-text-tertiary">
        {n(q.mentions, 'menção', 'menções')} · {n(q.likes, 'curtida', 'curtidas')} · última em {DM.format(new Date(q.last_seen))}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {q.examples.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <ChevronDown aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
            Trechos
          </Button>
        )}
        {q.status === 'open' && (
          <>
            <Button size="sm" variant="outline" onClick={() => onCreate(q)}>
              Criar card
            </Button>
            <Button size="sm" variant="ghost" onClick={() => set('dismissed')}>
              Descartar
            </Button>
          </>
        )}
        {q.status !== 'open' && (
          <Button size="sm" variant="ghost" onClick={() => set('open')}>
            Reabrir
          </Button>
        )}
        {q.status === 'used' && q.used_card_id && (
          <Link className="text-caption text-text-secondary underline" href={`/pipeline?card=${encodeURIComponent(q.used_card_id)}`}>
            Ver card
          </Link>
        )}
      </div>
      {open && (
        <ul className="flex flex-col gap-1.5 border-l-2 border-border pl-3">
          {q.examples.map((e) => (
            <li key={e.comment_id} className="text-caption text-text-secondary">
              “{e.excerpt}”{' '}
              {e.post_id && (
                <Link className="underline" href={`/biblioteca/post/${e.post_id}`}>
                  ver post
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Painel da aba Pesquisa do dia: o que o público pergunta, pede e rebate nos comentários (só Instagram). */
export function AudienceQuestions({ companyId }: { companyId: string }) {
  const platform = usePlatformFilter()
  const [filter, setFilter] = useState<AudienceFilter>('open')
  const [creating, setCreating] = useState<AudienceQuestion | null>(null)
  const state = useAudienceState(companyId)
  const list = useAudienceQuestions(companyId, filter)
  const collect = useCollectComments()
  const update = useUpdateAudienceQuestion()
  const { toast } = useToast()
  useAudienceRealtime(companyId)

  if (platform === 'linkedin') {
    return (
      <Shell>
        <p className="text-sm text-text-secondary">Disponível só para Instagram.</p>
      </Shell>
    )
  }
  if (state.isLoading || !state.data) {
    return (
      <Shell>
        <Skeleton className="h-24" />
      </Shell>
    )
  }
  const s = state.data
  if (!s.connected) {
    return (
      <Shell>
        <p className="text-sm text-text-secondary">Conecte o Instagram para ler os comentários.</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/conexoes">Conectar o Instagram</Link>
        </Button>
      </Shell>
    )
  }
  if (!s.hasCommentsScope) {
    return (
      <Shell>
        <p className="text-sm text-text-secondary">Desconecte e conecte o Instagram de novo, autorizando os comentários.</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/conexoes">Abrir Minhas redes</Link>
        </Button>
      </Shell>
    )
  }

  const busy = collect.isPending || Boolean(s.activeJobId)
  const questions = list.data ?? []
  const seed: CardSeed | null = creating ? { key: creating.id, title: creating.text, research: questionResearch(creating) } : null
  return (
    <Shell>
      <Segmented label="Filtro das perguntas" value={filter} onValueChange={setFilter} options={FILTERS} />
      {list.isLoading ? (
        <Skeleton className="h-24" />
      ) : questions.length === 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-text-secondary">
            {filter === 'open' && !s.lastCollectedAt ? 'A primeira leitura sai às 3h — ou leia agora.' : 'Nenhuma pergunta aqui.'}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {questions.map((q) => (
            <Row key={q.id} q={q} onCreate={setCreating} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-caption text-text-tertiary">
          {s.lastCollectedAt ? `Última leitura: ${DMH.format(new Date(s.lastCollectedAt))}` : 'Ainda sem leitura'}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => collect.mutate(undefined, { onError: () => toast({ title: 'Não deu para ler agora', tone: 'error' }) })}
        >
          {busy ? 'Lendo comentários…' : 'Ler comentários agora'}
        </Button>
      </div>
      <CreateCardDialog
        key={creating?.id ?? 'none'}
        seed={seed}
        onOpenChange={(o) => !o && setCreating(null)}
        onCreated={async (card) => {
          if (creating) await update.mutateAsync({ id: creating.id, status: 'used', cardId: card.id })
        }}
      />
    </Shell>
  )
}
