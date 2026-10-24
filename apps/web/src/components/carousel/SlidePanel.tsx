'use client'

import { Alert, Button, Input, Textarea } from '@/components/ui'
import type { EditorSlide } from '@/lib/queries/carousel-editor'

/** Aba "Slide": título e texto do slide selecionado (salva sozinho, por slide). */
export function SlidePanel({
  slide,
  position,
  locked,
  conflict,
  onChange,
  onTakeRemote,
}: {
  slide: EditorSlide | undefined
  position: number
  locked: boolean
  conflict: boolean
  onChange: (field: 'title' | 'body', value: string) => void
  onTakeRemote: () => void
}) {
  if (!slide) return <p className="text-sm text-text-tertiary">Adicione um slide para começar.</p>
  return (
    <div className="flex flex-col gap-4">
      {conflict && (
        <Alert
          tone="warning"
          title="Claude também mudou este slide"
          description="O que você está digitando fica; ao salvar, vence a sua versão."
          action={
            <Button size="sm" variant="secondary" onClick={onTakeRemote}>
              Ver a versão do Claude
            </Button>
          }
        />
      )}
      <Input label={`Título do slide ${position}`} value={slide.title} disabled={locked} onChange={(e) => onChange('title', e.target.value)} />
      <Textarea
        label={`Texto do slide ${position}`}
        value={slide.body}
        rows={6}
        disabled={locked}
        onChange={(e) => onChange('body', e.target.value)}
        helper="**trecho** sai em destaque; linha que começa com - vira tópico."
      />
    </div>
  )
}
