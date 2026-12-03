// Painel da direita: ajustes do que está selecionado; sem seleção, a página e o carrossel (tema,
// proporção e legenda).
import { useEffect, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, Bold, BringToFront, CaseUpper, Copy, Scissors, SendToBack, Trash2, Wand2 } from 'lucide-react'
import { resolveColor } from '@canvas'
import { FONT_KEYS, fontFamily, fontLabel } from './fonts'
import { Button, Segmented, Textarea } from '../components/ui'
import { cn } from '../lib/util'

const COLOR_TOKENS = [
  ['$text', 'Texto'],
  ['$muted', 'Secundária'],
  ['$accent', 'Destaque'],
  ['$background', 'Fundo'],
]
const KIND = { text: 'Texto', image: 'Imagem', shape: 'Forma', profile: 'Perfil' }
const CUT_NOTE = {
  working: 'Tirando o fundo…',
  no_subject: 'Não achei uma pessoa ou objeto para recortar. Ficou a imagem original.',
  unsupported_os: 'Tirar o fundo precisa do macOS 14 ou mais novo. Ficou a imagem original.',
  failed: 'Não deu para tirar o fundo. Ficou a imagem original; desligue e ligue para tentar de novo.',
}
const ROLE = { title: 'título', body: 'texto', kicker: 'chamada', cta: 'chamada final', counter: 'contador' }

export default function Inspector({ doc, page, pageIndex, selected, platform, ratios, onPatch, onDoc, onElement, onCutout, cutState, readOnly }) {
  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-l border-border bg-[#0b0b0d]">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {selected.length === 1 ? (
          <ElementPanel key={selected[0].id} el={selected[0]} doc={doc} onPatch={(patch, live) => onPatch(selected[0].id, patch, live)} onElement={onElement} onCutout={(on) => onCutout?.(selected[0], on)} cut={cutState?.[selected[0].id]} readOnly={readOnly} />
        ) : selected.length > 1 ? (
          <div className="flex flex-col gap-3">
            <Title>{selected.length} elementos</Title>
            <Row>
              <Button variant="subtle" size="sm" className="flex-1" disabled={readOnly} onClick={() => onElement('duplicate')}><Copy />Duplicar</Button>
              <Button variant="danger" size="sm" className="flex-1" disabled={readOnly} onClick={() => onElement('delete')}><Trash2 />Apagar</Button>
            </Row>
          </div>
        ) : (
          <DocPanel doc={doc} page={page} pageIndex={pageIndex} platform={platform} ratios={ratios} onDoc={onDoc} readOnly={readOnly} />
        )}
      </div>
    </aside>
  )
}

function ElementPanel({ el, doc, onPatch, onElement, onCutout, cut, readOnly }) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Title>{KIND[el.kind]}</Title>
        {el.kind === 'text' && el.role && <p className="mt-0.5 text-caption text-text-tertiary">O assistente escreve aqui como {ROLE[el.role]}.</p>}
      </div>

      {el.kind === 'text' && (
        <Section label="Fonte">
          <select
            disabled={readOnly}
            value={el.font}
            onChange={(e) => onPatch({ font: e.target.value })}
            className="h-9 w-full cursor-pointer rounded-sm border border-input-border bg-input px-2.5 text-sm outline-none focus:border-brand"
          >
            <option value="$title">Fonte dos títulos ({fontLabel(doc.theme.title_font)})</option>
            <option value="$body">Fonte do texto ({fontLabel(doc.theme.body_font)})</option>
            {FONT_KEYS.map((k) => (
              <option key={k} value={k} style={{ fontFamily: fontFamily(k) }}>
                {fontLabel(k)}
              </option>
            ))}
          </select>
          <Row>
            <NumberBox label="Tamanho" value={el.size} min={8} max={400} onChange={(v, live) => onPatch({ size: v }, live)} disabled={readOnly} />
            <Toggle title="Negrito" on={el.weight === 700} onClick={() => onPatch({ weight: el.weight === 700 ? 400 : 700 })} disabled={readOnly}><Bold /></Toggle>
            <Toggle title="Maiúsculas" on={el.uppercase} onClick={() => onPatch({ uppercase: !el.uppercase })} disabled={readOnly}><CaseUpper /></Toggle>
          </Row>
          <Row>
            <Segmented
              value={el.align}
              onChange={(v) => !readOnly && onPatch({ align: v })}
              options={[
                { value: 'left', icon: <AlignLeft /> },
                { value: 'center', icon: <AlignCenter /> },
                { value: 'right', icon: <AlignRight /> },
              ]}
            />
            <Segmented
              value={el.valign}
              onChange={(v) => !readOnly && onPatch({ valign: v })}
              options={[
                { value: 'top', icon: <ArrowUpToLine /> },
                { value: 'center', icon: <span className="text-micro">meio</span> },
                { value: 'bottom', icon: <ArrowDownToLine /> },
              ]}
            />
          </Row>
          <Slider label="Entrelinha" value={el.line_height} min={0.8} max={2.2} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v, live) => onPatch({ line_height: v }, live)} disabled={readOnly} />
          <label className="flex cursor-pointer items-center gap-2 text-caption text-text-secondary">
            <input type="checkbox" disabled={readOnly} checked={el.fit === 'shrink'} onChange={(e) => onPatch({ fit: e.target.checked ? 'shrink' : 'fixed' })} className="accent-[#e4ff57]" />
            <Wand2 className="size-3.5" /> Diminuir a letra para caber
          </label>
        </Section>
      )}

      {(el.kind === 'text' || el.kind === 'shape' || el.kind === 'profile') && (
        <Section label="Cor">
          <ColorPicker value={el.kind === 'shape' ? el.fill : el.color} theme={doc.theme} onChange={(c) => onPatch(el.kind === 'shape' ? { fill: c } : { color: c })} disabled={readOnly} />
        </Section>
      )}

      {el.kind === 'image' && (
        <Section label="Imagem">
          {el.brief && <p className="text-caption text-text-tertiary">{el.pending ? 'Buscando: ' : 'Para mostrar: '}{el.brief}</p>}
          {el.required && !el.photo_id && <p className="text-caption text-warning">Esta imagem é obrigatória: sem ela o carrossel não exporta.</p>}
          <Segmented value={el.fit} onChange={(v) => !readOnly && onPatch({ fit: v })} options={[{ value: 'cover', label: 'Preencher' }, { value: 'contain', label: 'Inteira' }]} />
          <label className="flex cursor-pointer items-center gap-2 text-caption text-text-secondary">
            <input type="checkbox" disabled={readOnly} checked={!!el.cutout} onChange={(e) => onCutout?.(e.target.checked)} className="accent-[#e4ff57]" />
            <Scissors className="size-3.5" /> Tirar o fundo
          </label>
          {el.cutout && cut && <p className={cn('text-caption', cut === 'working' ? 'text-text-tertiary' : 'text-warning')}>{CUT_NOTE[cut] || CUT_NOTE.failed}</p>}
        </Section>
      )}
      {(el.kind === 'image' || (el.kind === 'shape' && el.shape !== 'ellipse')) && (
        <Slider label="Cantos" value={el.radius} min={0} max={300} step={1} fmt={(v) => `${v}`} onChange={(v, live) => onPatch({ radius: v }, live)} disabled={readOnly} />
      )}
      {el.kind === 'profile' && (
        <label className="flex cursor-pointer items-center gap-2 text-caption text-text-secondary">
          <input type="checkbox" disabled={readOnly} checked={el.verified} onChange={(e) => onPatch({ verified: e.target.checked })} className="accent-[#e4ff57]" />
          Selo de verificado
        </label>
      )}

      <Slider label="Transparência" value={Math.round((1 - el.opacity) * 100)} min={0} max={100} step={1} fmt={(v) => `${v}%`} onChange={(v, live) => onPatch({ opacity: Math.round((1 - v / 100) * 100) / 100 }, live)} disabled={readOnly} />

      <Section label="Posição e tamanho">
        <div className="grid grid-cols-2 gap-2">
          <NumberBox label="X" value={el.x} onChange={(v, live) => onPatch({ x: v }, live)} disabled={readOnly} />
          <NumberBox label="Y" value={el.y} onChange={(v, live) => onPatch({ y: v }, live)} disabled={readOnly} />
          <NumberBox label="Largura" value={el.w} min={1} onChange={(v, live) => onPatch({ w: v }, live)} disabled={readOnly} />
          <NumberBox label="Altura" value={el.h} min={1} onChange={(v, live) => onPatch({ h: v }, live)} disabled={readOnly} />
          <NumberBox label="Giro" value={el.rotate} min={-180} max={180} onChange={(v, live) => onPatch({ rotate: v }, live)} disabled={readOnly} />
        </div>
        <Row>
          <Button variant="subtle" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('center-x')}>Centralizar</Button>
          <Button variant="subtle" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('center-y')}>No meio</Button>
        </Row>
      </Section>

      <Section label="Camada">
        <Row>
          <Button variant="subtle" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('front')}><BringToFront />Frente</Button>
          <Button variant="subtle" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('back')}><SendToBack />Trás</Button>
        </Row>
        <Row>
          <Button variant="subtle" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('duplicate')}><Copy />Duplicar</Button>
          <Button variant="danger" size="xs" className="flex-1" disabled={readOnly} onClick={() => onElement('delete')}><Trash2 />Apagar</Button>
        </Row>
      </Section>
    </div>
  )
}

function DocPanel({ doc, page, pageIndex, platform, ratios, onDoc, readOnly }) {
  const [caption, setCaption] = useState(doc.caption || '')
  useEffect(() => setCaption(doc.caption || ''), [doc.caption])
  const t = doc.theme
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Title>Carrossel</Title>
        <p className="mt-0.5 text-caption text-text-tertiary">
          {doc.pages.length} {doc.pages.length === 1 ? 'página' : 'páginas'}
          {page ? ` · página ${pageIndex + 1} escolhida` : ''}
        </p>
      </div>
      <Section label="Proporção">
        <div className="flex flex-wrap gap-1.5">
          {ratios.map((r) => (
            <button
              key={r}
              disabled={readOnly}
              onClick={() => r !== doc.ratio && onDoc({ op: 'doc.set', ratio: r })}
              className={cn('flex h-9 cursor-pointer items-center gap-2 rounded-sm border px-2.5 text-caption font-medium', doc.ratio === r ? 'border-brand bg-brand-muted text-text-primary' : 'border-border text-text-secondary hover:border-border-strong')}
            >
              <RatioIcon r={r} />
              {r}
            </button>
          ))}
        </div>
        {platform === 'instagram' && <p className="text-micro text-text-tertiary">O Instagram aceita carrossel em 1:1 e 4:5.</p>}
      </Section>
      <Section label="Cores do tema">
        <div className="grid grid-cols-2 gap-2">
          {[
            ['background', 'Fundo'],
            ['text', 'Texto'],
            ['muted', 'Secundária'],
            ['accent', 'Destaque'],
          ].map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 rounded-sm border border-border px-2 py-1.5 text-caption text-text-secondary hover:border-border-strong">
              <input type="color" disabled={readOnly} value={t[k]} onChange={(e) => onDoc({ op: 'doc.set', theme: { [k]: e.target.value.toUpperCase() } }, true)} onBlur={(e) => onDoc({ op: 'doc.set', theme: { [k]: e.target.value.toUpperCase() } })} className="size-6 cursor-pointer rounded-xs border-0 bg-transparent p-0" />
              {label}
            </label>
          ))}
        </div>
      </Section>
      <Section label="Fontes do tema">
        {[
          ['title_font', 'Títulos'],
          ['body_font', 'Texto'],
        ].map(([k, label]) => (
          <label key={k} className="flex items-center gap-2 text-caption text-text-secondary">
            <span className="w-14 shrink-0">{label}</span>
            <select disabled={readOnly} value={t[k]} onChange={(e) => onDoc({ op: 'doc.set', theme: { [k]: e.target.value } })} className="h-9 flex-1 cursor-pointer rounded-sm border border-input-border bg-input px-2 text-sm outline-none focus:border-brand" style={{ fontFamily: fontFamily(t[k]) }}>
              {FONT_KEYS.map((f) => (
                <option key={f} value={f}>
                  {fontLabel(f)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </Section>
      <Section label="Legenda do post">
        <Textarea rows={6} disabled={readOnly} value={caption} placeholder="O texto que vai embaixo do carrossel." onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== (doc.caption || '') && onDoc({ op: 'doc.set', caption: caption || null })} className="text-sm" />
      </Section>
    </div>
  )
}

function RatioIcon({ r }) {
  const [a, b] = r.split(':').map(Number)
  const h = 14
  return <span className="inline-block rounded-[2px] border-[1.5px] border-current" style={{ width: (h * a) / b, height: h }} />
}
const Title = ({ children }) => <h3 className="font-display text-section font-semibold">{children}</h3>
const Row = ({ children }) => <div className="flex items-center gap-2">{children}</div>
function Section({ label, children }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h4 className="text-caption font-medium text-text-secondary">{label}</h4>
      {children}
    </section>
  )
}
function Toggle({ on, children, title, onClick, disabled }) {
  return (
    <button title={title} disabled={disabled} onClick={onClick} className={cn('grid size-9 shrink-0 cursor-pointer place-items-center rounded-sm border transition-colors [&_svg]:size-4', on ? 'border-brand bg-brand-muted text-brand' : 'border-border text-text-secondary hover:border-border-strong')}>
      {children}
    </button>
  )
}
function NumberBox({ label, value, min = -9999, max = 9999, onChange, disabled }) {
  const [v, setV] = useState(String(Math.round(value * 10) / 10))
  useEffect(() => setV(String(Math.round(value * 10) / 10)), [value])
  const commit = () => {
    const n = Number(v.replace(',', '.'))
    if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)))
    else setV(String(value))
  }
  return (
    <label className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-sm border border-input-border bg-input px-2 focus-within:border-brand">
      <span className="shrink-0 text-micro text-text-tertiary">{label}</span>
      <input disabled={disabled} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation() }} className="w-full min-w-0 bg-transparent text-right text-sm tabular-nums outline-none" />
    </label>
  )
}
function Slider({ label, value, min, max, step, fmt, onChange, disabled }) {
  return (
    <label className="flex flex-col gap-1.5 text-caption text-text-secondary">
      <span className="flex justify-between">
        {label}
        <span className="text-text-tertiary tabular-nums">{fmt(value)}</span>
      </span>
      <input type="range" className="range" disabled={disabled} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value), true)} onPointerUp={(e) => onChange(Number(e.currentTarget.value), false)} />
    </label>
  )
}
function ColorPicker({ value, theme, onChange, disabled }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {COLOR_TOKENS.map(([t, label]) => (
        <button key={t} title={`${label} do tema`} disabled={disabled} onClick={() => onChange(t)} className={cn('size-7 cursor-pointer rounded-full border-2 transition-transform hover:scale-110', value === t ? 'border-brand' : 'border-border-strong')} style={{ background: resolveColor(t, theme) }} />
      ))}
      <label title="Outra cor" className={cn('relative size-7 cursor-pointer overflow-hidden rounded-full border-2', value.startsWith('#') ? 'border-brand' : 'border-border-strong')} style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}>
        <input type="color" disabled={disabled} value={resolveColor(value, theme)} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <span className="text-micro text-text-tertiary">{value.startsWith('$') ? 'cor do tema' : value}</span>
    </div>
  )
}
