'use client'

import { DESIGN_PRESETS, FONTS, type CarouselDesign, type FontKey } from '@repo/render/hash'
import { X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Badge, Button, Segmented, Select, Switch } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { DeckPhoto } from '@/lib/queries/carousel-deck'
import { PhotoPicker } from './PhotoPicker'

type ColorKey = 'background' | 'text' | 'muted' | 'accent' | 'photo_text'
const COLORS: { key: ColorKey; label: string }[] = [
  { key: 'background', label: 'Fundo' },
  { key: 'text', label: 'Texto' },
  { key: 'muted', label: 'Nome e contador' },
  { key: 'accent', label: 'Destaque' },
  { key: 'photo_text', label: 'Texto sobre foto' },
]
const HEX = /^#[0-9a-fA-F]{6}$/
const FONT_KEYS = Object.keys(FONTS) as FontKey[]

export type PresetKey = keyof typeof DESIGN_PRESETS
/** Preset → as três cores (`background/text/muted`). */
export const presetPatch = (k: PresetKey): Partial<CarouselDesign> => {
  const p = DESIGN_PRESETS[k]
  return { background: p.background, text: p.text, muted: p.muted }
}
export const PRESET_KEYS = Object.keys(DESIGN_PRESETS) as PresetKey[]

/** Hex com seletor nativo; o texto só vale quando é `#RRGGBB`. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  const id = useId()
  const [text, setText] = useState(value)
  // Valor mudou por fora (preset, Claude): o texto acompanha.
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm text-text-secondary">
        {label}
      </label>
      <input
        type="color"
        aria-label={`${label} (seletor)`}
        value={value.toLowerCase()}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="size-8 shrink-0 cursor-pointer rounded-xs border border-border bg-transparent p-0.5"
      />
      <input
        id={id}
        value={text}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim()
          setText(v)
          if (HEX.test(v)) onChange(v.toUpperCase())
        }}
        onBlur={() => setText(value)}
        className="h-8 w-22 rounded-xs border border-input-border bg-input px-2 font-mono text-caption text-text-primary uppercase outline-none focus-visible:border-ring"
      />
    </div>
  )
}

function Range({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange(v: number): void
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm text-text-secondary">
      <span className="flex justify-between">
        {label}
        <span className="text-text-tertiary">
          {value}
          {unit}
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-brand" />
    </label>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-border px-5 py-4">
      <h3 className="text-overline font-medium tracking-wide text-text-tertiary uppercase">{title}</h3>
      {children}
    </section>
  )
}

/**
 * Visual do carrossel (gaveta à direita; no celular, folha de baixo): cores, tipografia,
 * layout, foto do slide e o rodapé da marca. Mudanças vão para `onChange` (o editor
 * aplica na hora e salva com debounce).
 */
export function VisualPanel({
  design,
  own,
  locked,
  photos,
  photoId,
  onChange,
  onPromote,
  onReset,
  onPickPhoto,
  onUploadPhoto,
  onUsePhotoInAll,
  onRemovePhoto,
  onClose,
}: {
  design: CarouselDesign
  /** O card tem visual próprio (diferente do da marca). */
  own: boolean
  locked: boolean
  photos: DeckPhoto[]
  photoId: string | null
  onChange(patch: Partial<CarouselDesign>): void
  onPromote(): void
  onReset(): void
  onPickPhoto(id: string): void
  onUploadPhoto(file: File): Promise<void>
  onUsePhotoInAll(): void
  onRemovePhoto(): void
  onClose(): void
}) {
  return (
    <aside
      aria-label="Visual do carrossel"
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 flex max-h-[75dvh] flex-col rounded-t-lg border-t border-border bg-popover pb-safe shadow-overlay',
        'md:static md:z-auto md:max-h-none md:w-90 md:shrink-0 md:rounded-none md:border-t-0 md:border-l md:shadow-none',
      )}
    >
      <div className="flex items-center gap-3 border-b border-border px-5 py-3.5">
        <h2 className="flex-1 text-body font-medium text-text-primary">Visual</h2>
        <button type="button" aria-label="Fechar o visual" onClick={onClose} className="cursor-pointer text-text-secondary hover:text-text-primary">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <fieldset disabled={locked} className="min-h-0 flex-1 overflow-y-auto">
        {own && (
          <div className="px-5 pt-4">
            <Badge tone="info" dot>
              Este carrossel tem visual próprio
            </Badge>
          </div>
        )}
        <Section title="Cores">
          <div className="grid grid-cols-4 gap-2">
            {PRESET_KEYS.map((k) => {
              const p = DESIGN_PRESETS[k]
              const on = design.background === p.background && design.text === p.text
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(presetPatch(k))}
                  className={cn(
                    'flex cursor-pointer flex-col items-center gap-1.5 rounded-sm border p-2 text-caption text-text-secondary disabled:cursor-not-allowed',
                    on ? 'border-brand text-text-primary' : 'border-border hover:border-border-strong',
                  )}
                >
                  <span aria-hidden className="grid size-7 place-items-center rounded-full border border-border-strong text-[11px] font-bold" style={{ background: p.background, color: p.text }}>
                    Aa
                  </span>
                  {p.label}
                </button>
              )
            })}
          </div>
          {COLORS.map((c) => (
            <ColorField key={c.key} label={c.label} value={design[c.key]} onChange={(v) => onChange({ [c.key]: v })} />
          ))}
        </Section>

        <Section title="Tipografia">
          <div className="grid grid-cols-2 gap-2">
            <Select label="Título" value={design.title_font} onChange={(e) => onChange({ title_font: e.target.value as FontKey })} style={{ fontFamily: FONTS[design.title_font].family }}>
              {FONT_KEYS.map((k) => (
                <option key={k} value={k} style={{ fontFamily: FONTS[k].family }}>
                  {FONTS[k].label}
                </option>
              ))}
            </Select>
            <Select label="Texto" value={design.body_font} onChange={(e) => onChange({ body_font: e.target.value as FontKey })} style={{ fontFamily: FONTS[design.body_font].family }}>
              {FONT_KEYS.map((k) => (
                <option key={k} value={k} style={{ fontFamily: FONTS[k].family }}>
                  {FONTS[k].label}
                </option>
              ))}
            </Select>
          </div>
          <Range label="Tamanho do título" value={design.title_size} min={40} max={96} step={2} unit=" px" onChange={(v) => onChange({ title_size: v })} />
          <Range label="Tamanho do texto" value={design.body_size} min={28} max={80} step={2} unit=" px" onChange={(v) => onChange({ body_size: v })} />
          <Range label="Entrelinha" value={design.line_height} min={1.1} max={1.6} step={0.05} onChange={(v) => onChange({ line_height: Math.round(v * 100) / 100 })} />
          <div className="flex flex-wrap gap-2">
            <Segmented
              label="Alinhamento"
              value={design.align}
              onValueChange={(v) => onChange({ align: v })}
              options={[
                { value: 'left', label: 'Esquerda' },
                { value: 'center', label: 'Centro' },
              ]}
            />
            <Segmented
              label="Posição do texto"
              value={design.vertical}
              onValueChange={(v) => onChange({ vertical: v })}
              options={[
                { value: 'top', label: 'Em cima' },
                { value: 'center', label: 'No meio' },
              ]}
            />
          </div>
        </Section>

        <Section title="Layout">
          <Switch label="Cabeçalho (foto, nome e @)" checked={design.show_header} onCheckedChange={(v) => onChange({ show_header: v })} />
          <Switch label="Selo de verificado" checked={design.show_verified} onCheckedChange={(v) => onChange({ show_verified: v })} />
          <Switch label="Contador (3/8)" checked={design.show_counter} onCheckedChange={(v) => onChange({ show_counter: v })} />
          <CoverHint value={design.cover_hint} onChange={(v) => onChange({ cover_hint: v })} />
        </Section>

        <Section title="Foto do slide">
          <PhotoPicker
            photos={photos}
            current={photoId}
            overlay={design.overlay}
            onPick={onPickPhoto}
            onUpload={onUploadPhoto}
            onUseAll={onUsePhotoInAll}
            onRemove={onRemovePhoto}
            onOverlay={(v) => onChange({ overlay: v })}
          />
        </Section>

        <div className="flex flex-col gap-2 px-5 py-4">
          <Button variant="secondary" size="sm" onClick={onPromote}>
            Usar como padrão da marca
          </Button>
          <Button variant="ghost" size="sm" disabled={!own} onClick={onReset}>
            Voltar ao visual da marca
          </Button>
        </div>
      </fieldset>
    </aside>
  )
}

function CoverHint({ value, onChange }: { value: string; onChange(v: string): void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-text-secondary">
        Dica da capa <span className="text-text-tertiary">(vazio esconde)</span>
      </label>
      <input
        id={id}
        value={value}
        maxLength={20}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-xs border border-input-border bg-input px-3 text-sm text-text-primary outline-none focus-visible:border-ring"
      />
    </div>
  )
}
