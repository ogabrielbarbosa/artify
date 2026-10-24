'use client'

import { Drawer } from '@/components/ui'
import type { ActivityRow, EditorSlide } from '@/lib/queries/carousel-editor'

const FIELD_PT: Record<string, string> = { title: 'o título', body: 'o texto', cta: 'o CTA', caption: 'a legenda' }

function when(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
}

/** "Claude · mudou o título do slide 2" (H). */
export function activityText(row: ActivityRow, slides: EditorSlide[], userId: string): string {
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
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  activity: ActivityRow[]
  slides: EditorSlide[]
  userId: string
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Atividade">
      {activity.length === 0 ? (
        <p className="text-sm text-text-tertiary">Nada por aqui ainda. O que você e o seu assistente mudarem aparece aqui, na hora.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {activity.map((r) => (
            <li key={r.id} className="flex flex-col">
              <span className="text-sm text-text-primary">{activityText(r, slides, userId)}</span>
              <span className="text-caption text-text-tertiary">{when(r.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  )
}
