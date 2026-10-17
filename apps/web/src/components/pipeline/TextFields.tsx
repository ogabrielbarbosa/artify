'use client'

import { useState, type ReactNode } from 'react'
import { Input, Textarea } from '@/components/ui'
import type { TextContent } from '@/lib/queries/pipeline'
import { contentHeadingClass } from './ReelFields'

/** Onde o LinkedIn corta o post no feed ("ver mais"): 210 caracteres ou a 3ª quebra de linha. */
const SEE_MORE_CHARS = 210
const SEE_MORE_BREAKS = 3

/** Posição do corte do "ver mais" no texto, ou `null` quando o post cabe inteiro no feed. */
export function seeMoreCut(text: string): number | null {
  const limit = Math.min(text.length, SEE_MORE_CHARS)
  let breaks = 0
  let cut: number | null = text.length > SEE_MORE_CHARS ? SEE_MORE_CHARS : null
  for (let i = 0; i < limit; i += 1) {
    if (text[i] === '\n' && ++breaks === SEE_MORE_BREAKS) {
      cut = i
      break
    }
  }
  // Nada depois do corte para esconder: não há "ver mais".
  return cut !== null && text.slice(cut).trim() ? cut : null
}

/** O post como vai ao ar: o gancho abre, uma linha em branco, o corpo. */
export const postText = (c: Pick<TextContent, 'hook' | 'body'>): string =>
  [c.hook, c.body].filter((p) => p?.trim()).join('\n\n')

/** Hashtags como lista: separadas por espaço, vírgula ou quebra de linha. */
const parseTags = (raw: string): string[] => raw.split(/[\s,]+/).filter(Boolean)

function Hashtags({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  // O que a pessoa digita (com o espaço no fim) fica aqui; a lista é derivada.
  const [raw, setRaw] = useState(value.join(' '))
  return (
    <Input
      label="Hashtags"
      placeholder="#vendas #gestão"
      value={raw}
      onChange={(e) => {
        setRaw(e.target.value)
        onChange(parseTags(e.target.value))
      }}
    />
  )
}

/** Conteúdo do post de texto do LinkedIn (mapa §5.2): gancho, corpo com a prévia do "ver mais", CTA e hashtags. */
export function TextFields({
  content,
  onChange,
  title = 'Conteúdo do Texto',
  children,
}: {
  content: TextContent
  onChange: (patch: Partial<TextContent>) => void
  title?: string
  /** Campos próprios do formato, depois do corpo (ex.: descrição da imagem). */
  children?: ReactNode
}) {
  const full = postText(content)
  const cut = seeMoreCut(full)
  const count = full.length

  return (
    <section aria-label={title} className="flex flex-col gap-5">
      <h2 className={contentHeadingClass}>{title}</h2>
      <Textarea
        label="Gancho"
        placeholder="As primeiras linhas, antes do “ver mais”"
        value={content.hook ?? ''}
        onChange={(e) => onChange({ hook: e.target.value })}
        rows={2}
      />
      <Textarea
        label="Texto do post"
        placeholder="O resto do post"
        value={content.body ?? ''}
        onChange={(e) => onChange({ body: e.target.value })}
        rows={8}
      />
      {full && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-body font-medium text-text-primary">Prévia no feed</span>
            <span className="text-caption text-text-tertiary">
              {count} {count === 1 ? 'caractere' : 'caracteres'}
            </span>
          </div>
          <div
            aria-label="Prévia no feed"
            role="group"
            className="rounded-md border border-input-border bg-input p-3 text-sm leading-[1.45] break-words whitespace-pre-wrap text-text-primary"
          >
            <span data-testid="see-more-visible">{cut === null ? full : full.slice(0, cut)}</span>
            {cut !== null && (
              <>
                <div role="separator" aria-label="Corte do ver mais" className="my-2 flex items-center gap-2">
                  <hr className="flex-1 border-dashed border-border-strong" />
                  <span className="text-caption font-medium text-text-secondary">…ver mais</span>
                  <hr className="flex-1 border-dashed border-border-strong" />
                </div>
                <span data-testid="see-more-hidden" className="text-text-tertiary">
                  {full.slice(cut)}
                </span>
              </>
            )}
          </div>
        </div>
      )}
      <Input
        label="CTA"
        placeholder="O que a pessoa deve fazer no fim"
        value={content.cta ?? ''}
        onChange={(e) => onChange({ cta: e.target.value })}
      />
      <Hashtags value={content.hashtags} onChange={(hashtags) => onChange({ hashtags })} />
      {children}
    </section>
  )
}
