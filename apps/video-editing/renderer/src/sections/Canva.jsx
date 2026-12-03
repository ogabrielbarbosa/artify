// Canva: os carrosséis da pipeline e o editor (páginas lado a lado, zoom, elementos, estilos). O
// assistente, pelo MCP, escreve no mesmo carrossel e a pessoa vê ao vivo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Check, ChevronDown, CloudOff, Download, ExternalLink, FolderDown, ImageDown, LayoutTemplate, Loader2, Maximize, Minus, Plus, Redo2, RefreshCw, Search, Sparkles, Undo2,
} from 'lucide-react'
import { newElementId, newPageId, PAGE_WIDTH, RATIO_HEIGHT, ratiosFor, SYSTEM_STYLES } from '@canvas'
import { Badge, Button, Dialog, Empty, Field, Input, PageHeader, Segmented, Spinner, useToast } from '../components/ui'
import { Instagram, Linkedin } from '../components/icons'
import Stage from '../canva/Stage'
import LeftPanel from '../canva/LeftPanel'
import Inspector from '../canva/Inspector'
import StylePreview, { Mini } from '../canva/StylePreview'
import { injectFonts } from '../canva/fonts'
import { useCanvaDoc } from '../canva/useCanvaDoc'
import { bus, cn, LABELS, STATUS_COLOR, timeAgo, unwrap } from '../lib/util'

export default function Canva({ active }) {
  const [open, setOpen] = useState(() => sessionStorage.getItem('artify:canva') || null)
  const go = useCallback((id) => {
    setOpen(id)
    if (id) sessionStorage.setItem('artify:canva', id)
    else sessionStorage.removeItem('artify:canva')
  }, [])
  useEffect(() => injectFonts(), [])
  useEffect(() => bus.on('canva:open', ({ cardId }) => { go(cardId); bus.emit('go', 'canva') }), [go])
  return open ? <Editor key={open} cardId={open} active={active} onBack={() => go(null)} /> : <List active={active} onOpen={go} />
}

// ====================================================================== lista
function List({ active, onOpen }) {
  const toast = useToast()
  const [cards, setCards] = useState(null)
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [createFor, setCreateFor] = useState(null)
  const [brands, setBrands] = useState({})
  const [photos, setPhotos] = useState({})
  const load = useCallback(async () => {
    try {
      setCards(await unwrap(window.artify.canvaList()))
    } catch (e) {
      toast(e.message, 'error')
      setCards([])
    }
  }, [toast])
  useEffect(() => {
    if (!active) return
    load()
    unwrap(window.artify.canvaPhotos()).then((l) => setPhotos(Object.fromEntries(l.map((p) => [p.id, p.url])))).catch(() => {})
  }, [active, load])
  useEffect(() => {
    for (const p of ['instagram', 'linkedin']) unwrap(window.artify.canvaBrand(p)).then((b) => setBrands((m) => ({ ...m, [p]: b }))).catch(() => {})
  }, [])
  const shown = useMemo(() => (cards || []).filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase())), [cards, q])
  const withCanvas = shown.filter((c) => c.canvas)
  const without = shown.filter((c) => !c.canvas)

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Canva" subtitle="Carrosséis e documentos da sua pipeline. O seu assistente também cria aqui, ao vivo.">
        <label className="flex h-9 w-64 items-center gap-2 rounded-sm border border-input-border bg-input px-3 focus-within:border-brand">
          <Search className="size-4 text-text-tertiary" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar carrossel" className="w-full bg-transparent text-sm outline-none placeholder:text-text-tertiary" />
        </label>
        <Button variant="ghost" size="icon" title="Atualizar" onClick={load}><RefreshCw /></Button>
        <Button variant="brand" onClick={() => setCreating(true)}><Plus />Novo carrossel</Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        {cards === null ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[4/5] rounded-md" />)}
          </div>
        ) : !shown.length ? (
          <Empty icon={<LayoutTemplate />} title={q ? 'Nada com esse nome' : 'Nenhum carrossel ainda'} text={q ? 'Tente outra palavra.' : 'Crie um aqui ou peça ao seu assistente: "cria um carrossel sobre X no Canva".'}>
            {!q && <Button variant="brand" onClick={() => setCreating(true)}><Plus />Novo carrossel</Button>}
          </Empty>
        ) : (
          <div className="flex flex-col gap-8">
            {withCanvas.length > 0 && (
              <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
                {withCanvas.map((c) => <CanvasCard key={c.id} card={c} brand={brands[c.platform]} photos={photos} onOpen={() => onOpen(c.id)} />)}
              </div>
            )}
            {without.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="text-caption font-medium tracking-[0.6px] text-text-tertiary uppercase">Ainda sem Canva</h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {without.map((c) => (
                    <button key={c.id} onClick={() => setCreateFor(c)} className="group flex cursor-pointer items-center gap-3 rounded-md border border-border bg-surface p-3 text-left transition-colors hover:border-border-strong">
                      <NetIcon platform={c.platform} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.title}</span>
                        <span className="text-caption text-text-tertiary">{LABELS.format[c.format]} · {LABELS.status[c.status]}</span>
                      </span>
                      <span className="hidden shrink-0 text-caption font-medium text-brand group-hover:inline">Criar no Canva</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
      <CreateDialog open={creating} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); onOpen(id) }} />
      <CreateDialog open={!!createFor} card={createFor} onClose={() => setCreateFor(null)} onDone={(id) => { setCreateFor(null); onOpen(id) }} />
    </div>
  )
}

function CanvasCard({ card, brand, photos, onOpen }) {
  const doc = card.canvas
  const fresh = card.canvas_export && card.canvas_export.hash ? 'ok' : null
  return (
    <button onClick={onOpen} className="group flex cursor-pointer flex-col overflow-hidden rounded-md border border-border bg-surface text-left transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-raised">
      <div className="relative grid place-items-center overflow-hidden bg-[#0e0e10] p-4" style={{ backgroundImage: 'radial-gradient(#ffffff0d 1px, transparent 1px)', backgroundSize: '16px 16px' }}>
        <div className="relative">
          {doc.pages[1] && (
            <div className="absolute top-2 left-3 rotate-[4deg] opacity-60">
              <Mini doc={doc} page={doc.pages[1]} index={1} width={170} brand={brand} photos={photos} className="rounded-[3px]" />
            </div>
          )}
          <Mini doc={doc} page={doc.pages[0]} index={0} width={170} brand={brand} photos={photos} className="relative rounded-[3px] shadow-[0_12px_30px_-10px_#000]" />
        </div>
        <span className="absolute top-3 right-3 rounded-pill bg-[#000000aa] px-2 py-0.5 text-micro text-text-secondary backdrop-blur">{doc.pages.length} pág.</span>
      </div>
      <div className="flex flex-col gap-1.5 p-3.5">
        <span className="line-clamp-2 text-sm leading-5 font-medium">{card.title}</span>
        <span className="flex items-center gap-2 text-caption text-text-tertiary">
          <NetIcon platform={card.platform} small />
          <span className="size-1.5 rounded-full" style={{ background: STATUS_COLOR[card.status] }} />
          {LABELS.status[card.status]}
          <span className="ml-auto">{timeAgo(card.updated_at)}</span>
        </span>
        {!fresh && <span className="text-micro text-warning">Imagens ainda não geradas</span>}
      </div>
    </button>
  )
}

function NetIcon({ platform, small }) {
  const Icon = platform === 'linkedin' ? Linkedin : Instagram
  return <Icon className={cn(small ? 'size-3.5' : 'size-5', 'shrink-0 text-text-secondary')} />
}

/** Criar: carrossel novo (com card de ideia) ou o Canva de um card que já existe. */
function CreateDialog({ open, card, onClose, onDone }) {
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [platform, setPlatform] = useState('instagram')
  const [style, setStyle] = useState('twitter')
  const [chosenRatio, setRatio] = useState('4:5')
  const [styles, setStyles] = useState(SYSTEM_STYLES)
  const [busy, setBusy] = useState(false)
  const net = card ? card.platform : platform
  const ratio = ratiosFor(net).includes(chosenRatio) ? chosenRatio : '4:5'
  useEffect(() => {
    if (!open) return
    setTitle('')
    setBusy(false)
    unwrap(window.artify.canvaStyles()).then(setStyles).catch(() => {})
  }, [open])
  const submit = async () => {
    setBusy(true)
    try {
      if (card) {
        await unwrap(window.artify.canvaCreate(card.id, { style, ratio }))
        onDone(card.id)
      } else onDone(await unwrap(window.artify.canvaNewCard({ title: title.trim() || 'Novo carrossel', platform, style, ratio })))
    } catch (e) {
      toast(e.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={640}
      title={card ? 'Criar no Canva' : 'Novo carrossel'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="brand" loading={busy} onClick={submit}>Criar e abrir</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {card ? (
          <p className="text-sm">"{card.title}"</p>
        ) : (
          <>
            <Field label="Título">
              <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: 7 ferramentas de IA para criadores" onKeyDown={(e) => e.key === 'Enter' && submit()} />
            </Field>
            <Field label="Rede">
              <Segmented value={platform} onChange={setPlatform} options={[{ value: 'instagram', label: 'Instagram', icon: <Instagram /> }, { value: 'linkedin', label: 'LinkedIn (documento)', icon: <Linkedin /> }]} />
            </Field>
          </>
        )}
        <Field label="Estilo">
          <div className="grid grid-cols-4 gap-3">
            {styles.map((s) => (
              <button key={s.id} onClick={() => setStyle(s.id)} className={cn('cursor-pointer overflow-hidden rounded-sm border-2 text-left transition-colors', style === s.id ? 'border-brand' : 'border-transparent hover:border-border-strong')}>
                <StylePreview style={s} ratio={ratio} width={136} />
                <span className="block truncate px-1.5 py-1 text-caption">{s.name}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field label="Proporção">
          <Segmented value={ratio} onChange={setRatio} options={ratiosFor(net).map((r) => ({ value: r, label: r }))} />
        </Field>
      </div>
    </Dialog>
  )
}

// ====================================================================== editor
const STATUS_TEXT = { saved: 'Salvo', saving: 'Salvando…', offline: 'Sem conexão, guardando…' }

function Editor({ cardId, active, onBack }) {
  const toast = useToast()
  const c = useCanvaDoc(cardId, { toast, active })
  const stage = useRef(null)
  const [sel, setSel] = useState({ pageId: null, ids: [] })
  const [editingId, setEditingId] = useState(null)
  const [zoom, setZoom] = useState(0.3)
  const [uploading, setUploading] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [saveStyle, setSaveStyle] = useState(false)
  const [exportMenu, setExportMenu] = useState(false)
  const clip = useRef(null)
  const doc = c.doc
  const readOnly = c.card ? ['scheduled', 'publishing', 'published'].includes(c.card.publish_status) : false

  useEffect(() => {
    if (doc && (!sel.pageId || !doc.pages.some((p) => p.id === sel.pageId))) setSel({ pageId: doc.pages[0]?.id ?? null, ids: [] })
  }, [doc, sel.pageId])
  useEffect(() => {
    if (c.claude?.pageId && doc) {
      const i = doc.pages.findIndex((p) => p.id === c.claude.pageId)
      if (i >= 0 && !sel.ids.length && !editingId) stage.current?.showPage(i)
    }
  }, [c.claude]) // eslint-disable-line react-hooks/exhaustive-deps

  const pageIndex = doc ? Math.max(0, doc.pages.findIndex((p) => p.id === sel.pageId)) : 0
  const page = doc?.pages[pageIndex]
  const selected = page ? page.elements.filter((e) => sel.ids.includes(e.id)) : []

  // ---------------------------------------------------------------- ações
  const addElement = useCallback(
    (spec) => {
      if (!page) return
      if (page.elements.length >= 40) return toast('Esta página já tem 40 elementos, o máximo.', 'error')
      const { edit, ...el } = spec
      const id = newElementId()
      c.change([{ op: 'el.add', page: page.id, el: { ...el, id } }])
      setSel({ pageId: page.id, ids: [id] })
      if (edit) setTimeout(() => setEditingId(id), 30)
    },
    [c, page],
  )
  const clonePage = (p) => ({ ...structuredClone(p), id: newPageId(), elements: p.elements.map((e) => ({ ...structuredClone(e), id: newElementId() })) })

  const elementAction = useCallback(
    (what) => {
      if (!page || !selected.length) return
      const ids = selected.map((e) => e.id)
      const H = RATIO_HEIGHT[doc.ratio]
      if (what === 'delete') {
        c.change(ids.map((id) => ({ op: 'el.remove', page: page.id, id })))
        setSel({ pageId: page.id, ids: [] })
      } else if (what === 'duplicate') {
        if (page.elements.length + selected.length > 40) return toast('Esta página já está no máximo de 40 elementos.', 'error')
        const copies = selected.map((e) => ({ ...structuredClone(e), id: newElementId(), x: e.x + 30, y: e.y + 30 }))
        c.change(copies.map((el) => ({ op: 'el.add', page: page.id, el })))
        setSel({ pageId: page.id, ids: copies.map((e) => e.id) })
      } else if (what === 'front') c.change(ids.map((id) => ({ op: 'el.order', page: page.id, id, to: page.elements.length })))
      else if (what === 'back') c.change([...ids].reverse().map((id) => ({ op: 'el.order', page: page.id, id, to: 0 })))
      else if (what === 'center-x') c.change(selected.map((e) => ({ op: 'el.set', page: page.id, id: e.id, patch: { x: Math.round((PAGE_WIDTH - e.w) / 2) } })))
      else if (what === 'center-y') c.change(selected.map((e) => ({ op: 'el.set', page: page.id, id: e.id, patch: { y: Math.round((H - e.h) / 2) } })))
    },
    [c, doc, page, selected, toast],
  )

  const pageAction = useCallback(
    (what, p, i) => {
      if ((what === 'duplicate' || what === 'add') && doc.pages.length >= 20) return toast('O carrossel já tem 20 páginas, o máximo.', 'error')
      if (what === 'left' || what === 'right') c.change([{ op: 'page.move', id: p.id, to: what === 'left' ? i - 1 : i + 1 }])
      else if (what === 'duplicate') {
        const copy = clonePage(p)
        c.change([{ op: 'page.put', page: copy, to: i + 1 }])
        setSel({ pageId: copy.id, ids: [] })
      } else if (what === 'delete') setConfirm({ kind: 'delete-page', page: p, index: i })
      else if (what === 'add') {
        // página nova no layout de conteúdo do estilo (ou no mesmo layout da atual)
        c.change([{ op: 'page.add', after: p.id, layout: c.styles.find((s) => s.id === doc.style)?.layouts.content ? 'content' : p.layout }])
      }
    },
    [c, doc, toast],
  )

  const onUpload = useCallback(
    async (files) => {
      if (!files.length) return
      setUploading(true)
      try {
        let last = null
        for (const f of files) last = await unwrap(window.artify.canvaPhotoUpload({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
        await c.reloadPhotos()
        toast(files.length === 1 ? 'Imagem enviada.' : `${files.length} imagens enviadas.`)
        return last
      } catch (e) {
        toast(e.message, 'error')
      } finally {
        setUploading(false)
      }
    },
    [c, toast],
  )

  // ---------------------------------------------------------------- atalhos
  useEffect(() => {
    if (!active || !doc) return
    const onKey = (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable
      if (typing) return
      const cmd = e.metaKey || e.ctrlKey
      if (cmd && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (readOnly) return
        e.shiftKey ? c.redo() : c.undo()
      } else if (cmd && (e.key === '=' || e.key === '+')) { e.preventDefault(); stage.current?.zoomIn() }
      else if (cmd && e.key === '-') { e.preventDefault(); stage.current?.zoomOut() }
      else if (cmd && e.key === '0') { e.preventDefault(); stage.current?.fit() }
      else if (readOnly) return
      else if ((e.key === 'Backspace' || e.key === 'Delete') && selected.length) { e.preventDefault(); elementAction('delete') }
      else if (cmd && e.key.toLowerCase() === 'd' && selected.length) { e.preventDefault(); elementAction('duplicate') }
      else if (cmd && e.key.toLowerCase() === 'c' && selected.length) clip.current = structuredClone(selected)
      else if (cmd && e.key.toLowerCase() === 'v' && clip.current && page) {
        e.preventDefault()
        const copies = clip.current.map((el) => ({ ...structuredClone(el), id: newElementId(), x: el.x + 30, y: el.y + 30 }))
        c.change(copies.map((el) => ({ op: 'el.add', page: page.id, el })))
        setSel({ pageId: page.id, ids: copies.map((x) => x.id) })
      } else if (cmd && e.key.toLowerCase() === 'a' && page) { e.preventDefault(); setSel({ pageId: page.id, ids: page.elements.map((x) => x.id) }) }
      else if (e.key === 'Escape') setSel((s) => ({ ...s, ids: [] }))
      else if (e.key === 'Enter' && selected.length === 1 && selected[0].kind === 'text') { e.preventDefault(); setEditingId(selected[0].id) }
      else if (e.key.startsWith('Arrow') && selected.length) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        c.change(selected.map((x) => ({ op: 'el.set', page: page.id, id: x.id, patch: { x: x.x + d[0], y: x.y + d[1] } })))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, doc, c, selected, page, elementAction, readOnly])

  // arrastar imagens do Finder para a página
  const onDrop = async (e) => {
    e.preventDefault()
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
    if (!files.length || readOnly) return
    const id = await onUpload(files)
    if (id) {
      const photos = await unwrap(window.artify.canvaPhotos())
      const p = photos.find((x) => x.id === id)
      if (p) {
        const w = 720
        const h = Math.min(Math.round((w * p.height) / p.width), RATIO_HEIGHT[doc.ratio])
        addElement({ kind: 'image', photo_id: p.id, fit: 'cover', radius: 24, x: 180, y: Math.round((RATIO_HEIGHT[doc.ratio] - h) / 2), w, h, rotate: 0, opacity: 1 })
      }
    }
  }

  // ---------------------------------------------------------------- telas
  if (c.error && !doc && !c.missing) {
    return (
      <div className="flex h-full flex-col">
        <BackHeader onBack={onBack} title="Canva" />
        <Empty icon={<CloudOff />} title="Não deu para abrir" text={c.error}><Button variant="subtle" onClick={onBack}>Voltar</Button></Empty>
      </div>
    )
  }
  if (c.missing) {
    return (
      <div className="flex h-full flex-col">
        <BackHeader onBack={onBack} title={c.card?.title || 'Canva'} />
        <MissingCanvas card={c.card} onCreate={(o) => c.create(o).catch((e) => toast(e.message, 'error'))} />
      </div>
    )
  }
  if (!doc) {
    return (
      <div className="flex h-full flex-col">
        <BackHeader onBack={onBack} title="Canva" />
        <div className="grid flex-1 place-items-center"><Spinner className="size-6" /></div>
      </div>
    )
  }

  const exportPill = c.cutting ? (
    <Badge tone="neutral"><Loader2 className="size-3 animate-spin" />Tirando o fundo…</Badge>
  ) : c.exporting ? (
    <Badge tone="neutral"><Loader2 className="size-3 animate-spin" />Gerando imagens…</Badge>
  ) : c.exportState === 'fresh' ? (
    <Badge tone="success"><Check className="size-3" />Imagens prontas</Badge>
  ) : (
    <Badge tone="warning">Imagens desatualizadas</Badge>
  )

  return (
    <div className="flex h-full flex-col" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header className="drag flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <Button variant="ghost" size="sm" onClick={onBack} title="Voltar para a lista"><ArrowLeft />Canva</Button>
        <span className="h-5 w-px bg-border" />
        <NetIcon platform={c.card?.platform} small />
        <h1 className="min-w-0 truncate font-display text-section font-semibold">{c.card?.title}</h1>
        <span className={cn('ml-1 text-caption', c.status === 'offline' ? 'text-warning' : 'text-text-tertiary')}>{STATUS_TEXT[c.status]}</span>
        {c.claude && <Badge tone="orange" className="animate-fade-in"><Sparkles className="size-3" />Claude editando</Badge>}
        <div className="no-drag ml-auto flex items-center gap-1.5">
          <Button variant="ghost" size="icon" title="Desfazer (⌘Z)" disabled={!c.canUndo || readOnly} onClick={c.undo}><Undo2 /></Button>
          <Button variant="ghost" size="icon" title="Refazer (⇧⌘Z)" disabled={!c.canRedo || readOnly} onClick={c.redo}><Redo2 /></Button>
          <span className="mx-1 h-5 w-px bg-border" />
          <Button variant="ghost" size="icon" title="Diminuir (⌘−)" onClick={() => stage.current?.zoomOut()}><Minus /></Button>
          <button className="w-12 cursor-pointer text-center text-caption text-text-secondary tabular-nums hover:text-text-primary" title="Ajustar à tela (⌘0)" onClick={() => stage.current?.fit()}>{Math.round(zoom * 100)}%</button>
          <Button variant="ghost" size="icon" title="Aumentar (⌘+)" onClick={() => stage.current?.zoomIn()}><Plus /></Button>
          <Button variant="ghost" size="icon" title="Ajustar à tela (⌘0)" onClick={() => stage.current?.fit()}><Maximize /></Button>
          <span className="mx-1 h-5 w-px bg-border" />
          {exportPill}
          <div className="relative">
            <Button variant="brand" size="sm" onClick={() => setExportMenu((m) => !m)}><Download />Exportar<ChevronDown className="-mr-1" /></Button>
            {exportMenu && (
              <div className="absolute top-10 right-0 z-30 w-64 rounded-md border border-border-strong bg-popover p-1.5 shadow-overlay animate-pop-in" onMouseLeave={() => setExportMenu(false)}>
                <MenuItem icon={ImageDown} onClick={() => { setExportMenu(false); c.exportNow() }} title="Gerar imagens agora" text="Atualiza as imagens do card para publicar." />
                <MenuItem icon={FolderDown} onClick={() => { setExportMenu(false); c.exportNow({ toCard: false, toFolder: true }) }} title="Salvar no Mac" text={c.card?.platform === 'linkedin' ? 'Um PDF numa pasta.' : 'Um JPEG por página numa pasta.'} />
                <MenuItem icon={ExternalLink} onClick={() => { setExportMenu(false); window.artify.openWeb(`/pipeline?card=${cardId}`) }} title="Abrir o card no site" text="Agendar e publicar." />
              </div>
            )}
          </div>
        </div>
      </header>
      {readOnly && <p className="shrink-0 border-b border-border bg-info-muted px-4 py-2 text-caption text-info">A publicação está agendada ou feita: o carrossel fica só para leitura. Cancele no card para editar.</p>}
      <div className="flex min-h-0 flex-1">
        <LeftPanel
          doc={doc}
          page={page}
          styles={c.styles}
          photos={c.photos}
          brand={c.brand}
          readOnly={readOnly}
          onAdd={addElement}
          onApplyStyle={(s) => s.id !== doc.style && setConfirm({ kind: 'style', style: s })}
          onBackground={(patch, o) => page && c.change([{ op: 'page.set', id: page.id, background: patch }], { record: !o?.live })}
          onUpload={onUpload}
          uploading={uploading}
          onSaveStyle={() => setSaveStyle(true)}
          onDeleteStyle={(s) => setConfirm({ kind: 'delete-style', style: s })}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Stage
            ref={stage}
            doc={doc}
            photos={c.photoMap}
            brand={c.brand}
            cutState={c.cutState}
            selection={sel}
            onSelect={(s) => { setSel(s); if (editingId && !s.ids.includes(editingId)) setEditingId(null) }}
            onChange={(ops) => c.change(ops)}
            editingId={editingId}
            onEditText={setEditingId}
            claudePage={c.claude?.pageId}
            onPageAction={pageAction}
            onZoom={setZoom}
            readOnly={readOnly}
          />
          <PagesStrip doc={doc} photos={c.photoMap} brand={c.brand} current={sel.pageId} onPick={(p, i) => { setSel({ pageId: p.id, ids: [] }); stage.current?.showPage(i) }} onMove={(id, to) => c.change([{ op: 'page.move', id, to }])} onAdd={() => pageAction('add', doc.pages[doc.pages.length - 1], doc.pages.length - 1)} readOnly={readOnly} />
        </div>
        <Inspector
          doc={doc}
          page={page}
          pageIndex={pageIndex}
          selected={selected}
          platform={c.card?.platform}
          ratios={ratiosFor(c.card?.platform || 'instagram')}
          readOnly={readOnly}
          onPatch={(id, patch, live) => page && c.change([{ op: 'el.set', page: page.id, id, patch }], { record: !live })}
          onDoc={(op, live) => c.change([op], { record: !live })}
          onElement={elementAction}
          onCutout={(el, on) => page && c.setCutout(page.id, el, on)}
          cutState={c.cutState}
        />
      </div>

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'style' ? `Aplicar o estilo ${confirm.style.name}?` : confirm?.kind === 'delete-style' ? `Apagar o estilo ${confirm?.style.name}?` : `Apagar a página ${confirm ? confirm.index + 1 : ''}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancelar</Button>
            <Button
              variant={confirm?.kind === 'style' ? 'brand' : 'danger'}
              onClick={async () => {
                const k = confirm
                setConfirm(null)
                if (k.kind === 'style') c.change([{ op: 'style.apply', style: k.style.id }])
                else if (k.kind === 'delete-page') c.change([{ op: 'page.remove', id: k.page.id }])
                else if (k.kind === 'delete-style') {
                  try { await unwrap(window.artify.canvaStyleDelete(k.style.id)); await c.reloadStyles() } catch (e) { toast(e.message, 'error') }
                }
              }}
            >
              {confirm?.kind === 'style' ? 'Aplicar' : 'Apagar'}
            </Button>
          </>
        }
      >
        {confirm?.kind === 'style' ? 'O visual de todas as páginas muda. Os textos ficam; imagens e formas que você pôs à mão saem. Dá para desfazer com ⌘Z.' : confirm?.kind === 'delete-style' ? 'Os carrosséis que já usam ele não mudam.' : 'Dá para desfazer com ⌘Z.'}
      </Dialog>
      <SaveStyleDialog open={saveStyle} onClose={() => setSaveStyle(false)} onSave={async (name) => {
        try { await unwrap(window.artify.canvaStyleSave(name, cardId)); await c.reloadStyles(); toast(`Estilo "${name}" salvo.`); setSaveStyle(false) } catch (e) { toast(e.message, 'error') }
      }} />
    </div>
  )
}

function MenuItem({ icon: Icon, title, text, onClick }) {
  return (
    <button onClick={onClick} className="flex w-full cursor-pointer items-start gap-3 rounded-sm px-2.5 py-2 text-left hover:bg-muted">
      <Icon className="mt-0.5 size-4 text-text-secondary" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-caption text-text-tertiary">{text}</span>
      </span>
    </button>
  )
}

function BackHeader({ onBack, title }) {
  return (
    <PageHeader title={title} left={<Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft />Canva</Button>} />
  )
}

function MissingCanvas({ card, onCreate }) {
  const [style, setStyle] = useState('twitter')
  const [ratio, setRatio] = useState('4:5')
  const [styles, setStyles] = useState(SYSTEM_STYLES)
  const [busy, setBusy] = useState(false)
  useEffect(() => { unwrap(window.artify.canvaStyles()).then(setStyles).catch(() => {}) }, [])
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10 animate-page-in">
      <div>
        <h2 className="font-display text-h2 font-semibold">Este card ainda não tem Canva</h2>
        <p className="mt-1 text-body text-text-secondary">Escolha um estilo para começar, ou peça ao seu assistente para criar: você vê as páginas aparecendo aqui.</p>
      </div>
      <div className="grid grid-cols-4 gap-4">
        {styles.map((s) => (
          <button key={s.id} onClick={() => setStyle(s.id)} className={cn('cursor-pointer overflow-hidden rounded-md border-2 text-left', style === s.id ? 'border-brand' : 'border-transparent hover:border-border-strong')}>
            <StylePreview style={s} ratio={ratio} width={170} />
            <span className="block px-2 py-1.5 text-sm">{s.name}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Segmented value={ratio} onChange={setRatio} options={ratiosFor(card?.platform || 'instagram').map((r) => ({ value: r, label: r }))} />
        <Button variant="brand" className="ml-auto" loading={busy} onClick={async () => { setBusy(true); await onCreate({ style, ratio }); setBusy(false) }}>Começar</Button>
      </div>
    </div>
  )
}

function SaveStyleDialog({ open, onClose, onSave }) {
  const [name, setName] = useState('')
  useEffect(() => { if (open) setName('') }, [open])
  return (
    <Dialog open={open} onClose={onClose} title="Salvar como estilo" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="brand" disabled={!name.trim()} onClick={() => onSave(name.trim())}>Salvar</Button></>}>
      <p className="mb-3">O visual deste carrossel (cores, fontes e a primeira página de cada tipo) vira um estilo seu, para usar nos próximos. O seu assistente também pode usar.</p>
      <Input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Meu estilo preto e verde" onKeyDown={(e) => e.key === 'Enter' && name.trim() && onSave(name.trim())} />
    </Dialog>
  )
}

/** A fileira de miniaturas embaixo: escolher, reordenar (arrastando) e adicionar página. */
function PagesStrip({ doc, photos, brand, current, onPick, onMove, onAdd, readOnly }) {
  const [dragId, setDragId] = useState(null)
  const [over, setOver] = useState(null)
  return (
    <div className="flex h-[104px] shrink-0 items-center gap-2 overflow-x-auto border-t border-border bg-[#0b0b0d] px-4">
      {doc.pages.map((p, i) => (
        <button
          key={p.id}
          draggable={!readOnly}
          onDragStart={(e) => { setDragId(p.id); e.dataTransfer.effectAllowed = 'move' }}
          onDragOver={(e) => { e.preventDefault(); setOver(i) }}
          onDragEnd={() => { setDragId(null); setOver(null) }}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragId && dragId !== p.id) onMove(dragId, i); setDragId(null); setOver(null) }}
          onClick={() => onPick(p, i)}
          className={cn('relative shrink-0 cursor-pointer overflow-hidden rounded-xs border-2 transition-colors', current === p.id ? 'border-brand' : 'border-transparent hover:border-border-strong', over === i && dragId && 'border-brand-orange', dragId === p.id && 'opacity-40')}
        >
          <Mini doc={doc} page={p} index={i} width={(80 * PAGE_WIDTH) / RATIO_HEIGHT[doc.ratio]} photos={photos} brand={brand} />
          <span className="absolute bottom-0.5 left-1 rounded-[3px] bg-[#000000aa] px-1 text-micro text-white">{i + 1}</span>
        </button>
      ))}
      {!readOnly && doc.pages.length < 20 && (
        <button onClick={onAdd} title="Nova página" className="grid h-20 w-16 shrink-0 cursor-pointer place-items-center rounded-xs border border-dashed border-border-strong text-text-tertiary hover:border-brand hover:text-brand">
          <Plus className="size-5" />
        </button>
      )}
    </div>
  )
}
