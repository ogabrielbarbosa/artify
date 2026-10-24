'use client'

import { ACCENTS, BACKGROUNDS, DEFAULT_OPTIONS, FONTS, type Accent, type Background, type FontKey, type TemplateOptions } from '@repo/render/hash'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Alert, Badge, Button, EmptyState, Input, Segmented, Skeleton, Switch, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { carouselEditorApi, resolvedOf, type CarouselEditorApi, type TemplateRow } from '@/lib/queries/carousel-editor'
import type { PreviewRenderer } from '@/lib/render/preview'
import { useSlidePreviews } from '@/lib/render/useSlidePreviews'
import { useWorkspace } from '@/lib/workspace'

const FONT_CSS: Record<FontKey, string> = {
  inter: 'Inter, sans-serif',
  montserrat: 'Montserrat, sans-serif',
  lora: 'Lora, serif',
  poppins: 'Poppins, sans-serif',
  'dm-sans': "'DM Sans', sans-serif",
  'space-grotesk': "'Space Grotesk', sans-serif",
  'playfair-display': "'Playfair Display', serif",
  merriweather: 'Merriweather, serif',
  archivo: 'Archivo, sans-serif',
  'ibm-plex-sans': "'IBM Plex Sans', sans-serif",
}
const SAMPLE = {
  slides: [
    { title: 'Seu carrossel com o **seu visual**', body: 'Assim fica a capa.' },
    { title: 'Passo 1: **contexto**', body: '- Diga quem você é\n- Diga o que quer' },
    { title: 'Fim', body: 'O último slide leva o CTA.' },
  ],
  cta: 'Comenta VISUAL',
}
const SAMPLE_LABEL = ['capa', 'slide do meio', 'último slide']
const ring = (checked: boolean) => (checked ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface' : '')

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-body font-medium text-text-primary">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {children}
      </div>
    </div>
  )
}

/** Só as opções fora do padrão (o que o template guarda). */
function changedOptions(o: TemplateOptions): TemplateOptions {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => DEFAULT_OPTIONS[k as keyof TemplateOptions] !== v)) as TemplateOptions
}

/** Editor de template (H): o "Visual do carrossel" que saiu de Configurações, mais as opções, com prévia de 3 slides. */
export function TemplateEditor({ id, api = carouselEditorApi, renderer }: { id: string; api?: CarouselEditorApi; renderer?: PreviewRenderer }) {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()
  const list = useQuery({ queryKey: ['carousel-templates', companyId], queryFn: () => api.loadTemplates(companyId) })
  const brand = useQuery({ queryKey: ['carousel-brand', companyId, 'instagram'], queryFn: () => api.loadBrand(companyId, 'instagram'), staleTime: 600_000 })
  const saved = list.data?.find((t) => t.id === id)
  const [draft, setDraft] = useState<TemplateRow | null>(null)
  const [busy, setBusy] = useState(false)
  const t = draft ?? saved
  const previews = useSlidePreviews({ template: t ? resolvedOf(t) : undefined, brand: brand.data, ...SAMPLE, ...(renderer ? { renderer } : {}) })

  if (list.isPending) return <Skeleton className="m-8 h-96" />
  if (!t) {
    return (
      <EmptyState
        className="m-8"
        title="Template não encontrado"
        action={
          <Button variant="secondary" asChild>
            <Link href="/carrosseis/templates">Voltar para Templates</Link>
          </Button>
        }
      />
    )
  }
  const o = { ...DEFAULT_OPTIONS, ...t.options }
  const set = (patch: Partial<TemplateRow>) => setDraft({ ...t, ...patch })
  const setStyle = (patch: Partial<TemplateRow['style']>) => set({ style: { ...t.style, ...patch } })
  const setOption = (patch: TemplateOptions) => set({ options: changedOptions({ ...t.options, ...patch }) })
  const invalidate = () => qc.invalidateQueries({ queryKey: ['carousel-templates', companyId] })

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 md:px-8">
        <Button size="icon-sm" variant="ghost" aria-label="Voltar para Templates" asChild>
          <Link href="/carrosseis/templates">
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <h1 className="min-w-0 flex-1 truncate font-display text-h3 text-text-primary">{saved?.name ?? t.name}</h1>
        {saved?.is_default && <Badge tone="brand">Padrão</Badge>}
        {!t.system && !saved?.is_default && (
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await api.setDefaultTemplate(companyId, t.id)
                await invalidate()
                toast({ title: `${t.name} é o padrão`, tone: 'success' })
              } catch {
                toast({ title: 'Não deu para marcar como padrão', tone: 'error' })
              }
            }}
          >
            Usar como padrão
          </Button>
        )}
      </header>
      <div className="grid gap-8 px-4 pt-5 pb-12 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:px-8">
        <fieldset className="flex flex-col gap-5" disabled={t.system}>
          {t.system && <Alert tone="info" title="Template do sistema: duplique para editar." />}
          <Input label="Nome" value={t.name} onChange={(e) => set({ name: e.target.value })} />
          <Segmented
            label="Base"
            value={t.base}
            onValueChange={(base) => set({ base })}
            options={[
              { value: 'classico', label: 'Clássico' },
              { value: 'tweet', label: 'Tweet' },
            ]}
          />
          <Group label="Fundo">
            {(Object.keys(BACKGROUNDS) as Background[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={t.style.background === k}
                aria-label={BACKGROUNDS[k].label}
                title={BACKGROUNDS[k].label}
                onClick={() => setStyle({ background: k })}
                className={cn('size-9 rounded-md border border-border-strong', ring(t.style.background === k))}
                style={{ background: BACKGROUNDS[k].hex }}
              />
            ))}
          </Group>
          <Group label="Destaque">
            {(Object.keys(ACCENTS) as Accent[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={t.style.accent === k}
                aria-label={ACCENTS[k].label}
                title={ACCENTS[k].label}
                onClick={() => setStyle({ accent: k })}
                className={cn('size-9 rounded-full', ring(t.style.accent === k))}
                style={{ background: ACCENTS[k].hex }}
              />
            ))}
          </Group>
          <Group label="Fonte">
            {(Object.keys(FONTS) as FontKey[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={t.style.font === k}
                onClick={() => setStyle({ font: k })}
                className={cn('rounded-md border border-border px-3 py-1.5 text-sm text-text-primary', ring(t.style.font === k))}
                style={{ fontFamily: FONT_CSS[k] }}
              >
                {FONTS[k].label}
              </button>
            ))}
          </Group>
          <Switch label="Cabeçalho (foto, nome e @)" checked={o.show_brand} onCheckedChange={(v) => setOption({ show_brand: v })} />
          <Switch label="Contador (3/8)" checked={o.show_counter} onCheckedChange={(v) => setOption({ show_counter: v })} />
          {t.base === 'classico' && (
            <Switch
              label="Número no topo (02)"
              checked={o.number_style === 'numero'}
              onCheckedChange={(v) => setOption({ number_style: v ? 'numero' : 'nenhum' })}
            />
          )}
          {t.base === 'classico' && (
            <Input
              label="Texto da capa"
              value={o.cover_hint}
              maxLength={20}
              helper="Até 20 caracteres; vazio esconde."
              onChange={(e) => setOption({ cover_hint: e.target.value })}
            />
          )}
          {!t.system && (
            <div>
              <Button
                loading={busy}
                disabled={!draft || !t.name.trim()}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await api.updateTemplate(companyId, t.id, { name: t.name.trim(), base: t.base, style: t.style, options: t.options })
                    await invalidate()
                    setDraft(null)
                    toast({ title: 'Template salvo', tone: 'success' })
                  } catch {
                    toast({ title: 'Não deu para salvar', description: 'Já existe um template com esse nome?', tone: 'error' })
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Salvar template
              </Button>
            </div>
          )}
        </fieldset>
        <div className="grid grid-cols-3 gap-3">
          {SAMPLE.slides.map((_, i) => (
            <div key={i} className="aspect-[4/5] overflow-hidden rounded-md border border-border bg-muted">
              {previews.svgs[i] ? (
                <img src={previews.svgs[i]!} alt={`Prévia: ${SAMPLE_LABEL[i]}`} className="size-full" />
              ) : (
                <Skeleton className="size-full" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
