// Painel da esquerda do Canva: o que pôr na página (estilos, texto, imagens, formas e fundo).
import { useRef, useState } from 'react'
import { Circle, ImagePlus, Images, LayoutTemplate, Minus, PaintBucket, Shapes, Square, Type, Upload, X } from 'lucide-react'
import { RATIO_HEIGHT, resolveColor } from '@canvas'
import StylePreview from './StylePreview'
import { Button, Spinner } from '../components/ui'
import { cn } from '../lib/util'

const TABS = [
  { id: 'styles', label: 'Estilos', icon: LayoutTemplate },
  { id: 'text', label: 'Texto', icon: Type },
  { id: 'images', label: 'Imagens', icon: Images },
  { id: 'shapes', label: 'Formas', icon: Shapes },
  { id: 'background', label: 'Fundo', icon: PaintBucket },
]
const SWATCHES = ['#FFFFFF', '#F6F1E7', '#E9E4DA', '#111111', '#0B0B0C', '#1F2328', '#1D9BF0', '#E4FF57', '#FF5A1F', '#B4532A', '#7C3AED', '#16A34A']
const THEME_TOKENS = [
  ['$background', 'Fundo do tema'],
  ['$text', 'Texto do tema'],
  ['$accent', 'Destaque do tema'],
  ['$muted', 'Secundária do tema'],
]

export default function LeftPanel({ doc, page, styles, photos, brand, onAdd, onApplyStyle, onBackground, onUpload, uploading, onSaveStyle, onDeleteStyle, readOnly }) {
  const [tab, setTab] = useState('styles')
  const [open, setOpen] = useState(true)
  const H = RATIO_HEIGHT[doc.ratio]
  const pick = (id) => {
    if (tab === id && open) setOpen(false)
    else {
      setTab(id)
      setOpen(true)
    }
  }
  return (
    <div className="flex shrink-0 border-r border-border bg-[#0b0b0d]">
      <nav className="flex w-[68px] flex-col items-center gap-1 py-3">
        {TABS.map((t) => {
          const Icon = t.icon
          const on = open && tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => pick(t.id)}
              className={cn('flex w-14 cursor-pointer flex-col items-center gap-1 rounded-sm py-2 text-micro font-medium transition-colors', on ? 'bg-surface text-text-primary' : 'text-text-tertiary hover:bg-muted hover:text-text-secondary')}
            >
              <Icon className={cn('size-[18px]', on && 'text-brand')} />
              {t.label}
            </button>
          )
        })}
      </nav>
      {open && (
        <div className="flex w-[264px] flex-col border-l border-border animate-fade-in">
          <div className="flex h-12 shrink-0 items-center justify-between px-4">
            <h3 className="font-display text-section font-semibold">{TABS.find((t) => t.id === tab).label}</h3>
            <button onClick={() => setOpen(false)} className="cursor-pointer text-text-tertiary hover:text-text-primary" title="Fechar painel">
              <X className="size-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            {tab === 'styles' && (
              <div className="flex flex-col gap-4">
                <p className="text-caption text-text-tertiary">Troca o visual de todas as páginas. Os textos ficam.</p>
                <div className="grid grid-cols-2 gap-3">
                  {styles.map((s) => (
                    <div key={s.id} className="group relative">
                      <button
                        disabled={readOnly}
                        onClick={() => onApplyStyle(s)}
                        className={cn('w-full cursor-pointer overflow-hidden rounded-sm border text-left transition-[border-color,transform] hover:-translate-y-0.5', doc.style === s.id ? 'border-brand' : 'border-border hover:border-border-strong')}
                      >
                        <StylePreview style={s} ratio={doc.ratio} width={110} brand={brand} />
                        <span className="block truncate px-2 py-1.5 text-caption font-medium">{s.name}</span>
                      </button>
                      {!SYSTEM.has(s.id) && !readOnly && (
                        <button title="Apagar estilo" onClick={() => onDeleteStyle(s)} className="absolute top-1.5 right-1.5 hidden size-6 cursor-pointer place-items-center rounded-xs bg-[#000000aa] text-text-secondary group-hover:grid hover:text-error">
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {!readOnly && (
                  <Button variant="subtle" size="sm" onClick={onSaveStyle}>
                    Salvar este visual como estilo
                  </Button>
                )}
              </div>
            )}

            {tab === 'text' && (
              <div className="flex flex-col gap-2">
                <AddText label="Adicionar título" className="font-display text-h3 font-bold" onClick={() => onAdd(textEl({ font: '$title', size: 76, weight: 700, h: 220, H }))} disabled={readOnly} />
                <AddText label="Adicionar subtítulo" className="font-display text-section font-semibold" onClick={() => onAdd(textEl({ font: '$title', size: 48, weight: 700, h: 140, H }))} disabled={readOnly} />
                <AddText label="Adicionar texto" className="text-body" onClick={() => onAdd(textEl({ font: '$body', size: 38, weight: 400, h: 200, H }))} disabled={readOnly} />
                <AddText label="Destaque pequeno" className="text-caption tracking-[1px] uppercase" onClick={() => onAdd(textEl({ font: '$body', size: 28, weight: 700, h: 60, H, color: '$accent', uppercase: true }))} disabled={readOnly} />
                <p className="mt-2 text-caption text-text-tertiary">Clique duas vezes num texto para escrever. Use **assim** para destacar uma palavra.</p>
              </div>
            )}

            {tab === 'images' && (
              <div className="flex flex-col gap-3">
                <UploadButton onFiles={onUpload} busy={uploading} disabled={readOnly} />
                {photos.length === 0 ? (
                  <p className="text-caption text-text-tertiary">Suas imagens aparecem aqui. Envie fotos suas, prints e capturas para usar nos slides.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {photos.map((p) => (
                      <div key={p.id} className="group relative overflow-hidden rounded-xs border border-border bg-input" style={{ aspectRatio: `${p.width} / ${p.height}` }}>
                        <img src={p.url} alt="" className="size-full object-cover" draggable={false} />
                        {!readOnly && (
                          <div className="absolute inset-0 hidden flex-col justify-end gap-1 bg-[linear-gradient(transparent,#000000cc)] p-1.5 group-hover:flex">
                            <button className="cursor-pointer rounded-xs bg-[#ffffff1f] py-1 text-micro font-medium text-white backdrop-blur hover:bg-[#ffffff33]" onClick={() => onAdd(imageEl(p, H))}>
                              Pôr na página
                            </button>
                            <button className="cursor-pointer rounded-xs bg-[#ffffff1f] py-1 text-micro font-medium text-white backdrop-blur hover:bg-[#ffffff33]" onClick={() => onBackground({ photo_id: p.id, dim: page?.background.dim || 30 })}>
                              Usar de fundo
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'shapes' && (
              <div className="grid grid-cols-3 gap-2">
                <ShapeBtn label="Quadrado" icon={Square} onClick={() => onAdd(shapeEl('rect', 360, 360, H))} disabled={readOnly} />
                <ShapeBtn label="Arredondado" icon={Square} rounded onClick={() => onAdd(shapeEl('rect', 480, 300, H, 48))} disabled={readOnly} />
                <ShapeBtn label="Círculo" icon={Circle} onClick={() => onAdd(shapeEl('ellipse', 360, 360, H))} disabled={readOnly} />
                <ShapeBtn label="Linha" icon={Minus} onClick={() => onAdd(shapeEl('line', 600, 8, H))} disabled={readOnly} />
                <ShapeBtn label="Faixa" icon={Minus} onClick={() => onAdd({ ...shapeEl('rect', 1080, 140, H), x: 0 })} disabled={readOnly} />
              </div>
            )}

            {tab === 'background' && page && (
              <div className="flex flex-col gap-5">
                <section className="flex flex-col gap-2">
                  <h4 className="text-caption font-medium text-text-secondary">Cor da página</h4>
                  <div className="grid grid-cols-4 gap-2">
                    {THEME_TOKENS.map(([t, label]) => (
                      <Swatch key={t} color={resolveColor(t, doc.theme)} title={label} on={page.background.color === t} onClick={() => onBackground({ color: t })} disabled={readOnly} token />
                    ))}
                    {SWATCHES.map((c) => (
                      <Swatch key={c} color={c} title={c} on={page.background.color === c} onClick={() => onBackground({ color: c })} disabled={readOnly} />
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-caption text-text-secondary">
                    <input type="color" disabled={readOnly} value={resolveColor(page.background.color, doc.theme)} onChange={(e) => onBackground({ color: e.target.value.toUpperCase() })} className="size-7 cursor-pointer rounded-xs border border-border bg-transparent" />
                    Outra cor
                  </label>
                </section>
                <section className="flex flex-col gap-2">
                  <h4 className="text-caption font-medium text-text-secondary">Imagem de fundo</h4>
                  {page.background.photo_id ? (
                    <>
                      <label className="flex flex-col gap-1.5 text-caption text-text-secondary">
                        Escurecer: {page.background.dim}%
                        <input type="range" min={0} max={90} disabled={readOnly} value={page.background.dim} onChange={(e) => onBackground({ dim: Number(e.target.value) }, { live: true })} onPointerUp={(e) => onBackground({ dim: Number(e.currentTarget.value) })} className="range" />
                      </label>
                      <Button variant="subtle" size="sm" disabled={readOnly} onClick={() => onBackground({ photo_id: null })}>
                        Tirar imagem de fundo
                      </Button>
                    </>
                  ) : (
                    <p className="text-caption text-text-tertiary">Na aba Imagens, passe o mouse numa foto e clique em "Usar de fundo".</p>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const SYSTEM = new Set(['twitter', 'editorial', 'bold', 'minimal', 'impacto'])

const textEl = ({ font, size, weight, h, H, color = '$text', uppercase = false }) => ({
  kind: 'text',
  role: null,
  text: '',
  font,
  size,
  weight,
  color,
  align: 'left',
  valign: 'top',
  line_height: 1.2,
  fit: 'shrink',
  uppercase,
  x: 100,
  y: Math.round(H / 2 - h / 2),
  w: 880,
  h,
  rotate: 0,
  opacity: 1,
  edit: true,
})
const imageEl = (p, H) => {
  const w = 720
  const h = Math.round((w * p.height) / p.width)
  return { kind: 'image', photo_id: p.id, fit: 'cover', radius: 24, x: 180, y: Math.max(0, Math.round(H / 2 - h / 2)), w, h: Math.min(h, H), rotate: 0, opacity: 1 }
}
const shapeEl = (shape, w, h, H, radius = 0) => ({ kind: 'shape', shape, fill: '$accent', radius, x: Math.round(540 - w / 2), y: Math.round(H / 2 - h / 2), w, h, rotate: 0, opacity: 1 })

function AddText({ label, className, onClick, disabled }) {
  return (
    <button disabled={disabled} onClick={onClick} className={cn('w-full cursor-pointer rounded-sm border border-border bg-surface px-3 py-3 text-left transition-colors hover:border-border-strong hover:bg-muted disabled:opacity-50', className)}>
      {label}
    </button>
  )
}
function ShapeBtn({ label, icon: Icon, rounded, onClick, disabled }) {
  return (
    <button disabled={disabled} onClick={onClick} className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-sm border border-border bg-surface text-micro text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-50">
      <Icon className={cn('size-6 text-brand', rounded && 'rounded-md')} fill="currentColor" fillOpacity={0.25} />
      {label}
    </button>
  )
}
function Swatch({ color, title, on, onClick, disabled, token }) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn('relative aspect-square cursor-pointer rounded-xs border transition-transform hover:scale-105', on ? 'border-brand ring-2 ring-brand-border' : 'border-border-strong')}
      style={{ background: color }}
    >
      {token && <span className="absolute right-0.5 bottom-0.5 size-1.5 rounded-full bg-brand" />}
    </button>
  )
}
function UploadButton({ onFiles, busy, disabled }) {
  const input = useRef(null)
  return (
    <>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles([...e.target.files]); e.target.value = '' }} />
      <Button variant="brand" size="sm" disabled={disabled || busy} onClick={() => input.current.click()}>
        {busy ? <Spinner className="text-brand-foreground" /> : <Upload />}
        {busy ? 'Enviando…' : 'Enviar imagens'}
      </Button>
      <p className="-mt-1 flex items-center gap-1.5 text-micro text-text-tertiary">
        <ImagePlus className="size-3" /> Ou arraste imagens para a página.
      </p>
    </>
  )
}
