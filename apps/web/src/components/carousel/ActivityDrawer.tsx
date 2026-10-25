'use client'

import { MessageCircle } from 'lucide-react'
import { Drawer } from '@/components/ui'
import type { ActivityRow } from '@/lib/queries/carousel-deck'

function when(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
}

export function ActivityDrawer({
  open,
  onOpenChange,
  activity,
  describe,
  live = false,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  activity: ActivityRow[]
  /** Frase de cada linha (`activitySentence`). */
  describe: (row: ActivityRow) => string
  /** Ponto "ao vivo" no título e a nota do rodapé (I §9). */
  live?: boolean
}) {
  const title = live ? (
    <span className="inline-flex items-center gap-2.5">
      Atividade
      <span className="inline-flex h-5 items-center gap-1.5 rounded-pill bg-brand-orange-muted px-2 text-micro font-medium text-brand-orange">
        <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand-orange" />
        ao vivo
      </span>
    </span>
  ) : (
    'Atividade'
  )
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={title}>
      {activity.length === 0 ? (
        <p className="text-sm text-text-tertiary">Nada por aqui ainda. O que você e o seu assistente mudarem aparece aqui, na hora.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {activity.map((r) => (
            <li key={r.id} className="flex flex-col">
              <span className="text-sm text-text-primary">{describe(r)}</span>
              <span className="text-caption text-text-tertiary">{when(r.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
      {live && (
        <p className="mt-6 flex items-start gap-2.5 border-t border-border pt-4 text-caption text-text-tertiary">
          <MessageCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Você conversa no Claude e as mudanças chegam aqui em menos de 2 s. Clique num texto para assumir.
        </p>
      )}
    </Drawer>
  )
}
