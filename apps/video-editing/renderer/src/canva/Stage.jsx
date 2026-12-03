// O palco do Canva: as páginas lado a lado, coladas, num fundo infinito com zoom e arraste. Aqui se
// seleciona, move, redimensiona e gira (com guias de alinhamento) e se edita o texto no lugar.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, Plus, Sparkles, Trash2 } from 'lucide-react'
import { PAGE_WIDTH as W, RATIO_HEIGHT } from '@canvas'
import PageView from './PageView'
import { cn } from '../lib/util'

const MIN_ZOOM = 0.05
const MAX_ZOOM = 4
const SNAP_PX = 6
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

const Stage = forwardRef(function Stage(
  { doc, photos, brand, cutState, selection, onSelect, onChange, editingId, onEditText, claudePage, onPageAction, onZoom, readOnly },
  ref,
) {
  const root = useRef(null)
  const [view, setView] = useState({ zoom: 0.3, x: 80, y: 80 })
  const viewRef = useRef(view)
  viewRef.current = view
  const [drag, setDrag] = useState(null) // { kind, ... , override }
  const [guides, setGuides] = useState([])
  const [space, setSpace] = useState(false)
  const [overflow, setOverflow] = useState(() => new Map())
  const fitted = useRef(false)
  const H = RATIO_HEIGHT[doc.ratio]
  const n = doc.pages.length

  useEffect(() => onZoom?.(view.zoom), [view.zoom, onZoom])

  // ---------------------------------------------------------------- zoom e enquadramento
  const fit = useCallback(
    (animate = true) => {
      const r = root.current?.getBoundingClientRect()
      if (!r) return
      const zoom = clamp(Math.min((r.width - 160) / (n * W), (r.height - 150) / H), MIN_ZOOM, 1)
      setView({ zoom, x: (r.width - n * W * zoom) / 2, y: (r.height - H * zoom) / 2 + 10, animate })
    },
    [n, H],
  )
  const zoomAt = useCallback((factor, cx, cy) => {
    setView((v) => {
      const r = root.current.getBoundingClientRect()
      const px = cx ?? r.width / 2
      const py = cy ?? r.height / 2
      const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM)
      const k = zoom / v.zoom
      return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    })
  }, [])
  const showPage = useCallback(
    (i) => {
      const r = root.current?.getBoundingClientRect()
      if (!r) return
      setView((v) => {
        const zoom = Math.min(v.zoom, (r.height - 150) / H, (r.width - 120) / W)
        return { zoom, x: r.width / 2 - (i * W + W / 2) * zoom, y: (r.height - H * zoom) / 2 + 10, animate: true }
      })
    },
    [H],
  )
  useImperativeHandle(ref, () => ({ fit, zoomIn: () => zoomAt(1.25), zoomOut: () => zoomAt(0.8), zoomTo: (z) => zoomAt(z / viewRef.current.zoom), showPage }), [fit, zoomAt, showPage])
  useLayoutEffect(() => {
    if (!fitted.current && root.current) {
      fitted.current = true
      fit(false)
    }
  }, [fit])
  useEffect(() => {
    if (view.animate) {
      const t = setTimeout(() => setView((v) => ({ ...v, animate: false })), 320)
      return () => clearTimeout(t)
    }
  }, [view.animate])

  // pinça / ⌘+rolagem dão zoom no ponto do cursor; dois dedos movem
  useEffect(() => {
    const el = root.current
    const onWheel = (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey ? 0.012 : 0.004)), e.clientX - r.left, e.clientY - r.top)
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // espaço + arrastar move o palco
  useEffect(() => {
    const down = (e) => {
      if (e.code === 'Space' && !e.repeat && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) {
        e.preventDefault()
        setSpace(true)
      }
    }
    const up = (e) => e.code === 'Space' && setSpace(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // ---------------------------------------------------------------- coordenadas
  const toWorld = (clientX, clientY) => {
    const r = root.current.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom }
  }
  const pageAt = (wx) => clamp(Math.floor(wx / W), 0, n - 1)
  const pageOfId = (id) => doc.pages.findIndex((p) => p.id === id)

  // ---------------------------------------------------------------- guias de alinhamento
  function snap(pageIndex, ids, box) {
    const page = doc.pages[pageIndex]
    const tol = SNAP_PX / viewRef.current.zoom
    const xs = [0, W / 2, W]
    const ys = [0, H / 2, H]
    for (const e of page.elements) {
      if (ids.includes(e.id)) continue
      xs.push(e.x, e.x + e.w / 2, e.x + e.w)
      ys.push(e.y, e.y + e.h / 2, e.y + e.h)
    }
    const found = []
    let dx = 0
    let dy = 0
    let best = tol + 1
    for (const [edge, off] of [[box.x, 0], [box.x + box.w / 2, box.w / 2], [box.x + box.w, box.w]]) {
      for (const t of xs) {
        const d = Math.abs(edge - t)
        if (d < best && d <= tol) {
          best = d
          dx = t - off - box.x
          found[0] = { axis: 'x', at: t }
        }
      }
    }
    best = tol + 1
    for (const [edge, off] of [[box.y, 0], [box.y + box.h / 2, box.h / 2], [box.y + box.h, box.h]]) {
      for (const t of ys) {
        const d = Math.abs(edge - t)
        if (d < best && d <= tol) {
          best = d
          dy = t - off - box.y
          found[1] = { axis: 'y', at: t }
        }
      }
    }
    return { dx, dy, guides: found.filter(Boolean).map((g) => ({ ...g, page: pageIndex })) }
  }

  // ---------------------------------------------------------------- ponteiro
  function onPointerDown(e) {
    if (e.button === 1 || space) {
      e.preventDefault()
      const v = viewRef.current
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y })
      return
    }
    if (e.button !== 0) return
    const handle = e.target.closest('[data-handle]')
    const w = toWorld(e.clientX, e.clientY)
    if (handle && selection.ids.length === 1) {
      const pi = pageOfId(selection.pageId)
      const el = doc.pages[pi].elements.find((x) => x.id === selection.ids[0])
      if (!el || readOnly) return
      e.preventDefault()
      setDrag({ kind: handle.dataset.handle === 'rot' ? 'rotate' : 'resize', handle: handle.dataset.handle, pi, el, sx: w.x, sy: w.y, override: {} })
      return
    }
    const target = e.target.closest('[data-el]')
    const pageEl = e.target.closest('[data-page]')
    if (target && pageEl) {
      const pi = Number(pageEl.dataset.page)
      const page = doc.pages[pi]
      const id = target.dataset.el
      if (editingId === id) return
      let ids = selection.pageId === page.id ? selection.ids : []
      if (e.shiftKey) ids = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
      else if (!ids.includes(id)) ids = [id]
      onSelect({ pageId: page.id, ids })
      if (readOnly || e.shiftKey) return
      e.preventDefault()
      const start = Object.fromEntries(page.elements.filter((x) => ids.includes(x.id)).map((x) => [x.id, { x: x.x, y: x.y, w: x.w, h: x.h }]))
      setDrag({ kind: 'move', pi, ids, start, sx: w.x, sy: w.y, moved: false, override: {} })
      return
    }
    if (pageEl) {
      onSelect({ pageId: doc.pages[Number(pageEl.dataset.page)].id, ids: [] })
      return
    }
    onSelect({ pageId: selection.pageId, ids: [] })
    const v = viewRef.current
    setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y })
  }

  useEffect(() => {
    if (!drag) return
    const move = (e) => {
      if (drag.kind === 'pan') {
        setView((v) => ({ ...v, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy }))
        return
      }
      const w = toWorld(e.clientX, e.clientY)
      if (drag.kind === 'move') {
        let dx = w.x - drag.sx
        let dy = w.y - drag.sy
        if (!drag.moved && Math.hypot(dx, dy) * viewRef.current.zoom < 3) return
        const ids = drag.ids
        const boxes = ids.map((id) => drag.start[id])
        const bx = Math.min(...boxes.map((b) => b.x)) + dx
        const by = Math.min(...boxes.map((b) => b.y)) + dy
        const bw = Math.max(...boxes.map((b) => b.x + b.w)) - Math.min(...boxes.map((b) => b.x))
        const bh = Math.max(...boxes.map((b) => b.y + b.h)) - Math.min(...boxes.map((b) => b.y))
        const s = e.altKey ? { dx: 0, dy: 0, guides: [] } : snap(drag.pi, ids, { x: bx, y: by, w: bw, h: bh })
        dx += s.dx
        dy += s.dy
        setGuides(s.guides)
        // dentro do que o servidor aceita (até uma página para cada lado)
        const override = Object.fromEntries(
          ids.map((id) => [id, { x: clamp(Math.round(drag.start[id].x + dx), -W + 20, 2 * W - 20), y: clamp(Math.round(drag.start[id].y + dy), -H + 20, 2 * H - 20) }]),
        )
        setDrag((d) => ({ ...d, moved: true, override }))
      } else if (drag.kind === 'resize') {
        const el = drag.el
        const dx = w.x - drag.sx
        const dy = w.y - drag.sy
        let { x, y, w: bw, h: bh } = el
        const hd = drag.handle
        if (hd.includes('e')) bw = el.w + dx
        if (hd.includes('w')) {
          bw = el.w - dx
          x = el.x + dx
        }
        if (hd.includes('s')) bh = el.h + dy
        if (hd.includes('n')) {
          bh = el.h - dy
          y = el.y + dy
        }
        if (e.shiftKey && hd.length === 2) {
          const k = Math.max(bw / el.w, bh / el.h)
          bw = el.w * k
          bh = el.h * k
          if (hd.includes('w')) x = el.x + el.w - bw
          if (hd.includes('n')) y = el.y + el.h - bh
        }
        bw = clamp(bw, 16, 4000)
        bh = clamp(bh, 16, 4000)
        const patch = { x: Math.round(x), y: Math.round(y), w: Math.round(bw), h: Math.round(bh) }
        if (el.kind === 'text' && e.shiftKey && hd.length === 2) patch.size = Math.round(el.size * (bw / el.w) * 10) / 10
        setDrag((d) => ({ ...d, override: { [el.id]: patch } }))
      } else if (drag.kind === 'rotate') {
        const el = drag.el
        const cx = drag.pi * W + el.x + el.w / 2
        const cy = el.y + el.h / 2
        let deg = (Math.atan2(w.y - cy, w.x - cx) * 180) / Math.PI + 90
        if (deg > 180) deg -= 360
        deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg)
        if (Math.abs(deg) < 3) deg = 0
        setDrag((d) => ({ ...d, override: { [el.id]: { rotate: deg } } }))
      }
    }
    const up = () => {
      const d = drag
      setDrag(null)
      setGuides([])
      if (d.kind === 'pan' || !d.override || !Object.keys(d.override).length) return
      const page = doc.pages[d.pi]
      if (!page) return
      onChange(Object.entries(d.override).map(([id, patch]) => ({ op: 'el.set', page: page.id, id, patch })))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [drag]) // eslint-disable-line react-hooks/exhaustive-deps

  function onDoubleClick(e) {
    const target = e.target.closest('[data-el]')
    const pageEl = e.target.closest('[data-page]')
    if (!target || !pageEl || readOnly) return
    const page = doc.pages[Number(pageEl.dataset.page)]
    const el = page.elements.find((x) => x.id === target.dataset.el)
    if (el?.kind === 'text') {
      onSelect({ pageId: page.id, ids: [el.id] })
      onEditText(el.id)
    }
  }

  const reportOverflow = useCallback((id, over) => {
    setOverflow((m) => {
      if (!!m.get(id) === over) return m
      const next = new Map(m)
      next.set(id, over)
      return next
    })
  }, [])
  const overflowIds = new Set([...overflow].filter(([, v]) => v).map(([k]) => k))

  // ---------------------------------------------------------------- desenho
  const { zoom, x: vx, y: vy } = view
  const override = drag?.override
  const selPi = pageOfId(selection.pageId)
  const selPage = doc.pages[selPi]
  const selEls = selPage ? selPage.elements.filter((e) => selection.ids.includes(e.id)).map((e) => (override?.[e.id] ? { ...e, ...override[e.id] } : e)) : []
  const screen = (pi, x, y) => ({ left: vx + (pi * W + x) * zoom, top: vy + y * zoom })

  return (
    <div
      ref={root}
      className={cn('relative min-h-0 flex-1 overflow-hidden bg-[#0e0e10] select-none', space || drag?.kind === 'pan' ? 'cursor-grab' : '', drag?.kind === 'pan' && 'cursor-grabbing')}
      style={{ backgroundImage: 'radial-gradient(#ffffff0d 1px, transparent 1px)', backgroundSize: `${24}px ${24}px`, backgroundPosition: `${vx}px ${vy}px` }}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      {/* mundo: páginas lado a lado, coladas */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{ transform: `translate(${vx}px, ${vy}px) scale(${zoom})`, transition: view.animate ? 'transform 300ms cubic-bezier(0.16,1,0.3,1)' : undefined, willChange: 'transform' }}
      >
        <div className="absolute top-0 left-0 shadow-[0_30px_80px_-20px_#000]" style={{ width: n * W, height: H }} />
        {doc.pages.map((page, i) => (
          <div key={page.id} data-page={i} className="absolute top-0" style={{ left: i * W, width: W, height: H }}>
            <PageView
              doc={doc}
              page={page}
              index={i}
              photos={photos}
              brand={brand}
              cutState={cutState}
              editor
              override={selPi === i ? override : undefined}
              editingId={editingId}
              onTextCommit={(id, text) => {
                onEditText(null)
                const el = page.elements.find((x) => x.id === id)
                const clipped = [...text].slice(0, 2000).join('')
                if (el && el.text !== clipped) onChange([{ op: 'el.set', page: page.id, id, patch: { text: clipped } }])
              }}
              onOverflow={reportOverflow}
              overflowIds={overflowIds}
            />
          </div>
        ))}
      </div>

      {/* divisão entre as páginas e a página escolhida */}
      {doc.pages.map((p, i) =>
        i > 0 ? (
          <div key={`d${p.id}`} className="pointer-events-none absolute w-px bg-[#ffffff55]" style={{ left: vx + i * W * zoom, top: vy, height: H * zoom }} />
        ) : null,
      )}
      {selPage && (
        <div className="pointer-events-none absolute rounded-[2px] ring-2 ring-brand/70" style={{ ...screen(selPi, 0, 0), width: W * zoom, height: H * zoom }} />
      )}
      {claudePage &&
        doc.pages.map((p, i) =>
          p.id === claudePage ? (
            <div key={`c${p.id}`} className="pointer-events-none absolute animate-fade-in rounded-[2px] ring-2 ring-brand-orange" style={{ ...screen(i, 0, 0), width: W * zoom, height: H * zoom }}>
              <span className="absolute -bottom-9 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-pill bg-brand-orange px-2.5 py-1 text-micro font-semibold text-[#1a0d06]">
                <Sparkles className="size-3" /> Claude escrevendo
              </span>
            </div>
          ) : null,
        )}

      {/* rótulo e ações de cada página */}
      {doc.pages.map((p, i) => {
        const { left, top } = screen(i, 0, 0)
        const wpx = W * zoom
        return (
          <div key={`l${p.id}`} className="absolute flex items-center gap-1" style={{ left, top: top - 34, width: wpx }} onPointerDown={(e) => e.stopPropagation()}>
            <button
              onClick={() => onSelect({ pageId: p.id, ids: [] })}
              className={cn('cursor-pointer truncate text-caption font-medium', selection.pageId === p.id ? 'text-text-primary' : 'text-text-tertiary hover:text-text-secondary')}
            >
              Página {i + 1}
              {wpx > 220 && <span className="ml-1.5 text-text-tertiary">· {LAYOUT_LABEL[p.layout] || p.layout}</span>}
            </button>
            {!readOnly && wpx > 150 && (
              <span className="ml-auto flex items-center">
                {i > 0 && wpx > 260 && <PageBtn title="Mover para a esquerda" onClick={() => onPageAction('left', p, i)} icon={ArrowLeft} />}
                {i < n - 1 && wpx > 260 && <PageBtn title="Mover para a direita" onClick={() => onPageAction('right', p, i)} icon={ArrowRight} />}
                <PageBtn title="Duplicar página" onClick={() => onPageAction('duplicate', p, i)} icon={Copy} />
                {n > 1 && <PageBtn title="Apagar página" onClick={() => onPageAction('delete', p, i)} icon={Trash2} />}
                <PageBtn title="Nova página depois desta" onClick={() => onPageAction('add', p, i)} icon={Plus} />
              </span>
            )}
          </div>
        )
      })}

      {/* guias */}
      {guides.map((g, k) =>
        g.axis === 'x' ? (
          <div key={k} className="pointer-events-none absolute w-px bg-[#ff3ea5]" style={{ left: vx + (g.page * W + g.at) * zoom, top: vy, height: H * zoom }} />
        ) : (
          <div key={k} className="pointer-events-none absolute h-px bg-[#ff3ea5]" style={{ left: vx + g.page * W * zoom, top: vy + g.at * zoom, width: W * zoom }} />
        ),
      )}

      {/* seleção */}
      {selEls.map((el) => {
        const { left, top } = screen(selPi, el.x, el.y)
        const one = selEls.length === 1 && !readOnly && editingId !== el.id
        return (
          <div
            key={`s${el.id}`}
            className="pointer-events-none absolute border-2 border-brand"
            style={{ left, top, width: el.w * zoom, height: el.h * zoom, transform: el.rotate ? `rotate(${el.rotate}deg)` : undefined }}
          >
            {one &&
              HANDLES.map((h) => (
                <span
                  key={h}
                  data-handle={h}
                  className="pointer-events-auto absolute size-2.5 rounded-[2px] border-[1.5px] border-brand bg-[#0b0b0d]"
                  style={{ ...handlePos(h), cursor: `${h}-resize` }}
                />
              ))}
            {one && (
              <span data-handle="rot" title="Girar" className="pointer-events-auto absolute left-1/2 grid size-5 -translate-x-1/2 cursor-grab place-items-center rounded-full border-[1.5px] border-brand bg-[#0b0b0d]" style={{ top: -30 }}>
                <span className="size-1.5 rounded-full bg-brand" />
              </span>
            )}
            {drag?.kind === 'rotate' && el.rotate ? (
              <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 rounded-xs bg-popover px-1.5 py-0.5 text-micro text-text-primary">{el.rotate}°</span>
            ) : null}
          </div>
        )
      })}
    </div>
  )
})

const LAYOUT_LABEL = { cover: 'Capa', content: 'Conteúdo', end: 'Final' }
function handlePos(h) {
  const s = {}
  if (h.includes('n')) s.top = -6
  if (h.includes('s')) s.bottom = -6
  if (h.includes('w')) s.left = -6
  if (h.includes('e')) s.right = -6
  if (h === 'n' || h === 's') s.left = 'calc(50% - 5px)'
  if (h === 'e' || h === 'w') s.top = 'calc(50% - 5px)'
  return s
}
function PageBtn({ icon: Icon, title, onClick }) {
  return (
    <button title={title} onClick={onClick} className="grid size-6 cursor-pointer place-items-center rounded-xs text-text-tertiary transition-colors hover:bg-muted hover:text-text-primary">
      <Icon className="size-3.5" />
    </button>
  )
}

export default Stage
