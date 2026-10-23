'use client'

import { ACCENTS, BACKGROUNDS, FONTS, type Accent, type Background, type FontKey } from '@repo/render/hash'
import { useEffect, useState } from 'react'
import { Button, Skeleton, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import {
  DEFAULT_CAROUSEL_STYLE,
  fetchCarouselPreview,
  useCarouselStyle,
  useUpdateCarouselStyle,
  type CarouselStyleValue,
} from '@/lib/queries/carousel'
import { useWorkspace } from '@/lib/workspace'
import { SettingsSection } from './SettingsSection'

const PREVIEW_DEBOUNCE_MS = 400
const FONT_CSS: Record<FontKey, string> = { inter: 'Inter, sans-serif', montserrat: 'Montserrat, sans-serif', lora: 'Lora, serif' }

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  render,
  className,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  render: (o: { value: T; label: string }, checked: boolean) => React.ReactNode
  className?: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-body font-medium text-text-primary">{label}</span>
      <div role="radiogroup" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
        {options.map((o) => render(o, o.value === value))}
      </div>
    </div>
  )
}

const ring = (checked: boolean) => (checked ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface' : '')

/** Configurações → Visual do carrossel: template padrão, fundo, destaque e fonte (listas fechadas), com prévia. */
export function CarouselStyleForm() {
  const { companyId } = useWorkspace()
  const saved = useCarouselStyle(companyId)
  const update = useUpdateCarouselStyle()
  const { toast } = useToast()
  const [draft, setDraft] = useState<CarouselStyleValue | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const style = draft ?? saved.data ?? null

  useEffect(() => {
    if (!style) return
    let url: string | null = null
    let alive = true
    const t = setTimeout(() => {
      fetchCarouselPreview(style, companyId)
        .then((blob) => {
          if (!alive) return
          url = URL.createObjectURL(blob)
          setPreview(url)
        })
        .catch(() => alive && setPreview(null))
    }, PREVIEW_DEBOUNCE_MS)
    return () => {
      alive = false
      clearTimeout(t)
      if (url) URL.revokeObjectURL(url)
    }
  }, [style?.default_template, style?.background, style?.accent, style?.font, companyId]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<CarouselStyleValue>) => setDraft({ ...(style ?? DEFAULT_CAROUSEL_STYLE), ...patch })

  return (
    <SettingsSection
      id="visual-do-carrossel"
      title="Visual do carrossel"
      description="O layout fixo dos slides gerados pelo autor.ai: muda só a cópia. Sem IA de imagem."
    >
      {!style ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_200px]">
          <div className="flex flex-col gap-5">
            <Choice
              label="Template"
              value={style.default_template}
              onChange={(v) => set({ default_template: v })}
              options={[
                { value: 'classico', label: 'Clássico' },
                { value: 'tweet', label: 'Tweet' },
              ]}
              render={(o, checked) => (
                <Button
                  key={o.value}
                  role="radio"
                  aria-checked={checked}
                  size="sm"
                  variant={checked ? 'primary' : 'outline'}
                  onClick={() => set({ default_template: o.value })}
                >
                  {o.label}
                </Button>
              )}
            />
            <Choice
              label="Fundo"
              value={style.background}
              onChange={(v) => set({ background: v })}
              options={(Object.keys(BACKGROUNDS) as Background[]).map((k) => ({ value: k, label: BACKGROUNDS[k].label }))}
              render={(o, checked) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={o.label}
                  title={o.label}
                  onClick={() => set({ background: o.value })}
                  className={cn('size-9 rounded-md border border-border-strong', ring(checked))}
                  style={{ background: BACKGROUNDS[o.value].hex }}
                />
              )}
            />
            <Choice
              label="Destaque"
              value={style.accent}
              onChange={(v) => set({ accent: v })}
              options={(Object.keys(ACCENTS) as Accent[]).map((k) => ({ value: k, label: ACCENTS[k].label }))}
              render={(o, checked) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={o.label}
                  title={o.label}
                  onClick={() => set({ accent: o.value })}
                  className={cn('size-9 rounded-full', ring(checked))}
                  style={{ background: ACCENTS[o.value].hex }}
                />
              )}
            />
            <Choice
              label="Fonte"
              value={style.font}
              onChange={(v) => set({ font: v })}
              options={(Object.keys(FONTS) as FontKey[]).map((k) => ({ value: k, label: FONTS[k].label }))}
              render={(o, checked) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => set({ font: o.value })}
                  className={cn('rounded-md border border-border px-3 py-1.5 text-sm text-text-primary', ring(checked))}
                  style={{ fontFamily: FONT_CSS[o.value] }}
                >
                  {o.label}
                </button>
              )}
            />
            <div>
              <Button
                loading={update.isPending}
                disabled={!draft}
                onClick={() =>
                  update.mutate(style, {
                    onSuccess: () => {
                      setDraft(null)
                      toast({ title: 'Visual salvo', tone: 'success' })
                    },
                    onError: () => toast({ title: 'Não deu para salvar', tone: 'error' }),
                  })
                }
              >
                Salvar visual
              </Button>
            </div>
          </div>
          <div className="aspect-[4/5] overflow-hidden rounded-md border border-border bg-muted">
            {preview ? (
              <img src={preview} alt="Prévia de um slide com este visual" className="size-full object-cover" />
            ) : (
              <Skeleton className="size-full" />
            )}
          </div>
        </div>
      )}
    </SettingsSection>
  )
}
