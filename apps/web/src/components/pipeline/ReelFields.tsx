'use client'

import { arrayMove } from '@dnd-kit/sortable'
import { Plus, X } from 'lucide-react'
import { Input, Textarea } from '@/components/ui'
import type { ReelContent } from '@/lib/queries/pipeline'
import { SortableItem, SortableList, useItemKeys } from './SortableList'

export const contentHeadingClass = 'text-overline font-medium tracking-[0.8px] text-text-secondary uppercase'
export const listRowButtonClass =
  'grid size-6 coarse:size-10 shrink-0 cursor-pointer place-items-center rounded-xs text-text-tertiary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Conteúdo do Reel (mapa §5.2): hooks, batidas reordenáveis, CTA e instruções de gravação. Também é o do Vídeo do LinkedIn. */
export function ReelFields({
  content,
  onChange,
  title = 'Conteúdo do Reel',
}: {
  content: ReelContent
  onChange: (patch: Partial<ReelContent>) => void
  title?: string
}) {
  const keys = useItemKeys('beat', content.beats.length)
  const beats = content.beats

  return (
    <section aria-label={title} className="flex flex-col gap-5">
      <h2 className={contentHeadingClass}>{title}</h2>
      <Textarea
        label="Hook falado"
        placeholder="A primeira frase do vídeo"
        value={content.spoken_hook ?? ''}
        onChange={(e) => onChange({ spoken_hook: e.target.value })}
        rows={2}
      />
      <Input
        label="Hook na tela"
        placeholder="O texto que aparece nos primeiros segundos"
        value={content.on_screen_hook ?? ''}
        onChange={(e) => onChange({ on_screen_hook: e.target.value })}
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-medium text-text-primary">Batidas</span>
          <span className="text-caption text-text-tertiary">{plural(beats.length, 'batida', 'batidas')}</span>
        </div>
        <SortableList
          id="beats"
          label="Batidas"
          keys={keys.keys}
          onMove={(from, to) => {
            keys.move(from, to)
            onChange({ beats: arrayMove(beats, from, to) })
          }}
        >
          {keys.keys.map((key, i) => (
            <SortableItem key={key} id={key} handleLabel={`Arrastar batida ${i + 1}`}>
              {(handle) => (
                <div className="flex h-11 items-center gap-2 rounded-md border border-input-border bg-input pr-2 pl-1.5 focus-within:border-ring">
                  {handle}
                  <span aria-hidden className="w-5 shrink-0 font-mono text-caption text-text-tertiary">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <input
                    aria-label={`Batida ${i + 1}`}
                    placeholder="O que acontece neste trecho"
                    value={beats[i] ?? ''}
                    onChange={(e) => onChange({ beats: beats.map((b, j) => (j === i ? e.target.value : b)) })}
                    className="min-w-0 flex-1 bg-transparent text-body text-text-primary outline-none placeholder:text-text-tertiary max-md:text-body-lg"
                  />
                  <button
                    type="button"
                    aria-label={`Remover batida ${i + 1}`}
                    onClick={() => {
                      keys.remove(i)
                      onChange({ beats: beats.filter((_, j) => j !== i) })
                    }}
                    className={listRowButtonClass}
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </div>
              )}
            </SortableItem>
          ))}
        </SortableList>
        <button
          type="button"
          onClick={() => {
            keys.add()
            onChange({ beats: [...beats, ''] })
          }}
          className="flex h-9 w-fit cursor-pointer items-center gap-2 rounded-sm px-2.5 text-body text-text-secondary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus aria-hidden className="size-3.5" />
          Adicionar batida
        </button>
      </div>

      <Input
        label="CTA"
        placeholder="O que a pessoa deve fazer no fim"
        value={content.cta ?? ''}
        onChange={(e) => onChange({ cta: e.target.value })}
      />
      <Textarea
        label="Instruções de gravação"
        placeholder="Cenário, luz, cortes, legenda…"
        value={content.recording_notes ?? ''}
        onChange={(e) => onChange({ recording_notes: e.target.value })}
        rows={3}
      />
      <Textarea
        label="Legenda"
        placeholder="O texto do post, pronto para colar ao publicar"
        value={content.caption ?? ''}
        onChange={(e) => onChange({ caption: e.target.value })}
        rows={3}
      />
    </section>
  )
}
