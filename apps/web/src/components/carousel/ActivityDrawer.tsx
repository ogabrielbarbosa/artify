'use client'

import { MessageCircle } from 'lucide-react'
import { Drawer } from '@/components/ui'
import type { ActivityRow } from '@/lib/queries/carousel-editor'

const FIELD_PT: Record<string, string> = { title: 'o título', body: 'o texto', cta: 'o CTA', caption: 'a legenda' }

function when(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
}

/** "Claude · mudou o título do slide 2" (H). */
export function activityText(row: ActivityRow, slides: { id: string }[], userId: string): string {
  const who = row.origin === 'mcp' ? (row.origin_detail ?? 'Assistente') : row.created_by === userId ? 'Você' : 'Alguém da equipe'
  const pos = row.slide_id ? slides.findIndex((s) => s.id === row.slide_id) + 1 : 0
  const slide = pos > 0 ? `do slide ${pos}` : 'de um slide'
  const fields = row.fields.map((f) => FIELD_PT[f] ?? f)
  const list = fields.length > 1 ? `${fields.slice(0, -1).join(', ')} e ${fields.at(-1)}` : (fields[0] ?? 'o conteúdo')
  const what: Record<string, string> = {
    slide_set: `mudou ${list} ${slide}`,
    slide_added: pos > 0 ? `criou o slide ${pos}` : 'criou um slide',
    slide_removed: 'tirou um slide',
    slide_moved: pos > 0 ? `moveu o slide ${pos}` : 'mudou a ordem dos slides',
    slides_replaced: 'reescreveu os slides',
    meta_set: `mudou ${list}`,
    template_applied: 'trocou o template',
    render_started: 'pediu as imagens',
  }
  return `${who} · ${what[row.action] ?? row.action}`
}

export function ActivityDrawer({
  open,
  onOpenChange,
  activity,
  slides,
  userId,
  describe,
  live = false,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  activity: ActivityRow[]
  slides: { id: string }[]
  userId: string
  /** Frase de cada linha (o editor de formato único usa `activitySentence`). */
  describe?: (row: ActivityRow) => string
  /** Ponto "ao vivo" no título e a nota do rodapé (I §9). */
  live?: boolean
}) {
  const text = describe ?? ((r: ActivityRow) => activityText(r, slides, userId))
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
              <span className="text-sm text-text-primary">{text(r)}</span>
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
