'use client'

import { Textarea } from '@/components/ui'
import type { ImageContent } from '@/lib/queries/pipeline'
import { TextFields } from './TextFields'

/** Conteúdo do post de imagem do LinkedIn: os campos de texto mais a descrição da imagem. */
export function ImageFields({ content, onChange }: { content: ImageContent; onChange: (patch: Partial<ImageContent>) => void }) {
  return (
    <TextFields content={content} onChange={onChange} title="Conteúdo da Imagem">
      <Textarea
        label="Descrição da imagem"
        placeholder="O que a imagem mostra, estilo, texto sobre ela"
        value={content.image_brief ?? ''}
        onChange={(e) => onChange({ image_brief: e.target.value })}
        rows={3}
      />
    </TextFields>
  )
}
