// Uma página do Canva no tamanho real (1080 × H). O mesmo desenho serve ao editor (com zoom por fora)
// e à exportação (fotografado na janela escondida), então o que a pessoa vê é o que sai.
import { useLayoutEffect, useRef, useState } from 'react'
import { ImageOff, Loader2, Scissors } from 'lucide-react'
import { PAGE_WIDTH, RATIO_HEIGHT, resolveColor, resolveFont, resolveText } from '@canvas'
import { fontFamily } from './fonts'

/** `**trecho**` → destaque na cor do acento. */
function Marked({ text, accent }) {
  const parts = String(text).split(/(\*\*[^*]+?\*\*)/g)
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
      <span key={i} style={{ color: accent }}>
        {p.slice(2, -2)}
      </span>
    ) : (
      <span key={i}>{p}</span>
    ),
  )
}

/** Texto com ajuste: `shrink` diminui a letra até caber (até a metade); avisa se nem assim coube. */
function TextBox({ el, theme, n, total, editing, onCommit, onOverflow, editor }) {
  const box = useRef(null)
  const [size, setSize] = useState(el.size)
  const text = resolveText(el.text, n, total)
  useLayoutEffect(() => {
    const node = box.current
    if (!node || editing) return
    const fit = () => {
      let s = el.size
      node.style.fontSize = `${s}px`
      if (el.fit === 'shrink') {
        const min = Math.max(8, el.size / 2)
        while (node.scrollHeight > el.h + 3 && s > min) {
          s = Math.max(min, s - Math.max(1, s * 0.04))
          node.style.fontSize = `${s}px`
        }
      }
      setSize(s)
      onOverflow?.(el.id, node.scrollHeight > el.h + 3)
    }
    fit()
    const again = () => fit()
    document.fonts.addEventListener('loadingdone', again)
    return () => document.fonts.removeEventListener('loadingdone', again)
  }, [el.text, el.size, el.w, el.h, el.fit, el.font, el.weight, el.line_height, el.uppercase, theme.title_font, theme.body_font, n, total, editing]) // eslint-disable-line react-hooks/exhaustive-deps

  const style = {
    fontFamily: fontFamily(resolveFont(el.font, theme)),
    fontWeight: el.weight,
    fontSize: editing ? el.size : size,
    lineHeight: el.line_height,
    color: resolveColor(el.color, theme),
    textAlign: el.align,
    textTransform: el.uppercase ? 'uppercase' : 'none',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    width: '100%',
  }
  const justify = el.valign === 'center' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start'
  if (editing) {
    return (
      <div className="flex h-full" style={{ justifyContent: 'flex-start', flexDirection: 'column' }}>
        <div
          ref={(n) => {
            if (n && !n.dataset.ready) {
              n.dataset.ready = '1'
              n.innerText = el.text
              n.focus()
              const r = document.createRange()
              r.selectNodeContents(n)
              const s = window.getSelection()
              s.removeAllRanges()
              s.addRange(r)
            }
          }}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') e.currentTarget.blur()
          }}
          onBlur={(e) => onCommit?.(el.id, e.currentTarget.innerText.replace(/\n$/, ''))}
          className="min-h-full outline-none"
          style={{ ...style, caretColor: resolveColor('$accent', theme), cursor: 'text' }}
        />
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ justifyContent: justify }}>
      <div ref={box} style={style}>
        {text ? <Marked text={text} accent={resolveColor('$accent', theme)} /> : editor ? <span style={{ opacity: 0.35 }}>{placeholderOf(el)}</span> : null}
      </div>
    </div>
  )
}
const placeholderOf = (el) => ({ title: 'Título', body: 'Texto', kicker: 'Chamada', cta: 'Chamada para ação' })[el.role] || 'Texto'

function Verified({ size }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path fill="#1D9BF0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" />
      <path fill="#fff" d="m10.54 16.4-3.53-3.53 1.41-1.41 2.12 2.12 4.95-4.95 1.41 1.41z" />
    </svg>
  )
}

function Profile({ el, theme, brand }) {
  const h = el.h
  const avatar = Math.round(h * 0.86)
  const b = brand || { name: 'Seu nome', handle: 'seu.perfil', avatar: null, verified: true }
  if (el.variant === 'handle') {
    // Só o @ e o selo (estilo Impacto), sem foto nem nome, e um fio do fim do texto até a borda direita da caixa.
    const color = resolveColor(el.color, theme)
    return (
      <div className="flex h-full items-center" style={{ fontFamily: fontFamily(theme.body_font), fontSize: h * 0.6, fontWeight: 700, color, lineHeight: 1 }}>
        <span className="min-w-0 shrink truncate">@{b.handle}</span>
        {el.verified && b.verified !== false && (
          <span className="flex shrink-0" style={{ marginLeft: h * 0.16 }}>
            <Verified size={Math.round(h * 0.6)} />
          </span>
        )}
        <span className="min-w-0 flex-1" style={{ marginLeft: h * 0.4, height: Math.max(2, Math.round(h * 0.045)), background: color }} />
      </div>
    )
  }
  return (
    <div className="flex h-full items-center" style={{ gap: h * 0.2, fontFamily: fontFamily(theme.body_font) }}>
      <div className="shrink-0 overflow-hidden rounded-full" style={{ width: avatar, height: avatar, background: resolveColor('$muted', theme) }}>
        {b.avatar && <img src={b.avatar} alt="" className="size-full object-cover" />}
      </div>
      <div className="flex min-w-0 flex-col" style={{ gap: h * 0.04 }}>
        <span className="flex items-center" style={{ gap: h * 0.08, fontSize: h * 0.3, fontWeight: 700, color: resolveColor(el.color, theme), lineHeight: 1.15 }}>
          <span className="truncate">{b.name}</span>
          {el.verified && b.verified !== false && <Verified size={h * 0.3} />}
        </span>
        <span className="truncate" style={{ fontSize: h * 0.26, color: resolveColor(el.muted, theme), lineHeight: 1.15 }}>
          @{b.handle}
        </span>
      </div>
    </div>
  )
}

function Photo({ url, fit = 'cover', editor }) {
  if (!url) {
    return editor ? (
      <div className="grid size-full place-items-center bg-[#00000014] text-[#00000055]">
        <ImageOff style={{ width: 64, height: 64 }} />
      </div>
    ) : null
  }
  return <img src={url} alt="" draggable={false} className="pointer-events-none size-full select-none" style={{ objectFit: fit }} />
}

/**
 * Espaço de imagem ainda vazio (só no editor e nas miniaturas; na exportação não aparece): pontilhado,
 * com o que a imagem deve mostrar (`brief`) e "buscando imagem…" enquanto o pedido anda.
 */
function EmptySlot({ brief, pending, label = 'Espaço para imagem', radius = 0, compact }) {
  const size = compact ? 30 : 34
  return (
    <div
      className="flex size-full flex-col items-center justify-center overflow-hidden text-center"
      style={{ border: '6px dashed rgba(128,128,128,0.75)', borderRadius: radius, background: 'rgba(128,128,128,0.12)', padding: 32, gap: 18, color: 'rgba(128,128,128,0.95)', fontFamily: 'system-ui, sans-serif', fontSize: size, lineHeight: 1.25 }}
    >
      {pending ? <Loader2 className="animate-spin" style={{ width: 72, height: 72 }} /> : <ImageOff style={{ width: 72, height: 72 }} />}
      <span style={{ fontWeight: 600 }}>{pending ? 'buscando imagem…' : label}</span>
      {brief && <span style={{ opacity: 0.85, display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{brief}</span>}
    </div>
  )
}

/** Selo sobre a imagem no editor: recortando ou o porquê de não ter recortado. */
const CUT_TEXT = { working: 'tirando o fundo…', no_subject: 'sem pessoa ou objeto para recortar', unsupported_os: 'tirar o fundo pede macOS 14 ou mais novo', failed: 'não deu para tirar o fundo' }
function CutBadge({ state }) {
  return (
    <div className="absolute flex items-center" style={{ left: 16, top: 16, gap: 12, padding: '10px 18px', borderRadius: 999, background: 'rgba(0,0,0,0.72)', color: '#fff', fontFamily: 'system-ui, sans-serif', fontSize: 30, fontWeight: 600 }}>
      {state === 'working' ? <Loader2 className="animate-spin" style={{ width: 30, height: 30 }} /> : <Scissors style={{ width: 30, height: 30 }} />}
      {CUT_TEXT[state] || CUT_TEXT.failed}
    </div>
  )
}

/**
 * `override`: { [elementId]: patch } para mostrar o arraste antes de gravar; `hidden`: ids que não
 * aparecem (ex.: o texto sendo editado é desenhado pelo editor); `onOverflow(id, bool)` avisa texto
 * que não cabe. `slots`: desenha os espaços de imagem vazios (padrão: no editor); `cutState`:
 * { [elementId]: estado do recorte } para o selo no editor.
 */
export default function PageView({ doc, page, index, photos, brand, editor = false, slots = editor, cutState, override, editingId, onTextCommit, onOverflow, overflowIds }) {
  const H = RATIO_HEIGHT[doc.ratio]
  const theme = doc.theme
  const total = doc.pages.length
  const bgUrl = page.background.photo_id ? photos?.[page.background.photo_id] : null
  return (
    <div className="relative overflow-hidden" style={{ width: PAGE_WIDTH, height: H, background: resolveColor(page.background.color, theme) }}>
      {page.background.photo_id && (
        <div className="absolute inset-0">
          <Photo url={bgUrl} editor={editor} />
          {page.background.dim > 0 && <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${page.background.dim / 100})` }} />}
        </div>
      )}
      {slots && !page.background.photo_id && page.background.slot && (
        <div className="absolute" style={{ inset: 24 }}>
          <EmptySlot pending={page.background.pending} label="Espaço para a imagem de fundo" />
        </div>
      )}
      {page.elements.map((raw) => {
        const el = override?.[raw.id] ? { ...raw, ...override[raw.id] } : raw
        const over = editor && overflowIds?.has(el.id)
        return (
          <div
            key={el.id}
            data-el={el.id}
            className="absolute"
            style={{
              left: el.x,
              top: el.y,
              width: el.w,
              height: el.h,
              transform: el.rotate ? `rotate(${el.rotate}deg)` : undefined,
              opacity: el.opacity,
              outline: over ? '4px dashed #ef4444' : undefined,
              outlineOffset: 4,
            }}
          >
            {el.kind === 'text' && (
              <TextBox el={el} theme={theme} n={index + 1} total={total} editing={editingId === el.id} onCommit={onTextCommit} onOverflow={onOverflow} editor={editor} />
            )}
            {el.kind === 'image' &&
              (el.photo_id ? (
                <div className="size-full overflow-hidden" style={{ borderRadius: el.radius }}>
                  <Photo url={photos?.[el.photo_id]} fit={el.fit} editor={editor} />
                </div>
              ) : slots ? (
                <EmptySlot brief={el.brief} pending={el.pending} radius={el.radius} compact={el.w < 500} />
              ) : null)}
            {el.kind === 'image' && editor && cutState?.[el.id] && <CutBadge state={cutState[el.id]} />}
            {el.kind === 'shape' && (
              <div
                className="size-full"
                style={{ background: resolveColor(el.fill, theme), borderRadius: el.shape === 'ellipse' ? '50%' : el.radius }}
              />
            )}
            {el.kind === 'profile' && <Profile el={el} theme={theme} brand={brand} />}
          </div>
        )
      })}
    </div>
  )
}
