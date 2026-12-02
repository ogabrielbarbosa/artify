import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, FolderOpen, Save, Folder, RotateCw, Square, Play, X, Clapperboard, Mic, Loader2 } from 'lucide-react'
import { Badge, Button, useToast } from '../components/ui'
import { bus, cn } from '../lib/util'

const SCAN_MS = 3000
const shortDir = (d) => (d || '').replace(/^\/Users\/[^/]+/, '~')

// Estúdios do HyperFrames (os que o Claude abre e os que você abre aqui), cada um no seu <webview>.
export default function Editor({ active }) {
  const toast = useToast()
  const stage = useRef(null)
  const views = useRef(new Map()) // url -> <webview>
  const known = useRef(new Set())
  const firstScan = useRef(true)
  const [live, setLive] = useState([])
  const [drafts, setDrafts] = useState([])
  const [recents, setRecents] = useState([])
  const [activeUrl, setActiveUrl] = useState(null)
  const [busy, setBusy] = useState(null) // texto do carregamento
  const busyRef = useRef(false)
  const liveRef = useRef([])
  const activeRef = useRef(null)
  liveRef.current = live
  activeRef.current = activeUrl

  const current = live.find((s) => s.url === activeUrl) || null

  const refreshLists = useCallback(async () => {
    const [r, d] = await Promise.all([window.artify.listRecents(), window.artify.listDrafts()])
    setRecents(r)
    setDrafts(d)
  }, [])

  const show = useCallback((url) => {
    setActiveUrl(url)
    for (const [u, v] of views.current) v.hidden = u !== url
  }, [])

  const ensureView = useCallback((studio) => {
    let v = views.current.get(studio.url)
    if (!v && stage.current) {
      v = document.createElement('webview')
      v.setAttribute('src', studio.url)
      v.setAttribute('allowpopups', '')
      v.hidden = true
      stage.current.appendChild(v)
      views.current.set(studio.url, v)
    }
    return v
  }, [])

  const scan = useCallback(async () => {
    let list
    try { list = await window.artify.listStudios() } catch { return }
    const fresh = list.filter((s) => !known.current.has(s.url))
    for (const s of list) { known.current.add(s.url); ensureView(s) }
    for (const [u, v] of views.current) if (!list.some((s) => s.url === u)) { v.remove(); views.current.delete(u) }
    setLive(list)
    if (fresh.length && !firstScan.current) {
      const s = fresh[fresh.length - 1]
      window.artify.rememberStudio(s)
      refreshLists()
      show(s.url)
      if (!busyRef.current) {
        toast(`Estúdio aberto: ${s.name}`)
        bus.emit('go', 'editor')
      }
    } else if (!list.some((s) => s.url === activeRef.current)) {
      show(list.length ? list[0].url : null)
    }
    firstScan.current = false
  }, [ensureView, refreshLists, show, toast])

  useEffect(() => {
    refreshLists()
    scan()
    const t = setInterval(scan, SCAN_MS)
    return () => clearInterval(t)
  }, [scan, refreshLists])
  useEffect(() => { for (const [u, v] of views.current) v.hidden = u !== activeUrl }, [activeUrl, live])

  const run = useCallback(async (label, fn) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(label)
    try { return await fn() } finally { busyRef.current = false; setBusy(null) }
  }, [])

  const afterOpen = useCallback(async (url) => {
    await refreshLists()
    await scan()
    const s = liveRef.current.find((x) => x.url === url) || liveRef.current.find((x) => url.startsWith(`http://127.0.0.1:${x.port}/`))
    if (s) { known.current.add(s.url); show(s.url) }
  }, [refreshLists, scan, show])

  const openDir = useCallback((dir) => run('Abrindo o estúdio… (na primeira vez pode levar um minuto)', async () => {
    const r = await window.artify.openProject(dir)
    if (!r.ok) return toast(r.error, 'error', 9000)
    await afterOpen(r.url)
  }), [run, afterOpen, toast])

  const newProject = useCallback((opts) => run('Criando o projeto…', async () => {
    const r = await window.artify.newProject(opts || null)
    if (!r.ok) return toast(r.error, 'error', 9000)
    await afterOpen(r.url)
    toast(opts?.card ? `Projeto criado para o card “${opts.card.title}”. Fica como rascunho até você salvar.` : 'Projeto novo criado. Ele fica como rascunho até você clicar em Salvar.')
  }), [run, afterOpen, toast])

  const save = useCallback(() => {
    const s = liveRef.current.find((x) => x.url === activeRef.current)
    if (!s || !s.draft) return Promise.resolve(false)
    return run('Salvando…', async () => {
      const r = await window.artify.saveProject(s)
      if (r.canceled) return false
      if (!r.ok) { toast(r.error, 'error', 9000); return false }
      await afterOpen(r.url)
      toast(`Salvo em ${shortDir(r.dir)}`)
      return true
    })
  }, [run, afterOpen, toast])

  const choose = useCallback(async () => { const d = await window.artify.chooseProject(); if (d) openDir(d) }, [openDir])
  const reload = () => { const v = views.current.get(activeRef.current); if (v) v.reload() }

  async function stop() {
    const s = current
    if (!s) return
    let del = false
    if (s.draft) {
      const choice = await window.artify.askCloseDraft(s)
      if (choice === 'cancel') return
      if (choice === 'save') { await save(); return }
      del = choice === 'delete'
    }
    await run(`Fechando ${s.name}…`, async () => {
      const r = await window.artify.stopStudio(s)
      if (!r.ok) toast(r.error, 'error', 8000)
      else if (del) { await window.artify.deleteDraft(s.dir); toast(`Rascunho ${s.name} apagado.`) }
      else toast(s.draft ? `${s.name} fechado. Ele continua em Rascunhos.` : `${s.name} fechado. Ele continua em Recentes.`)
      await refreshLists()
      await scan()
    })
  }

  // Pedidos de outras áreas e do menu.
  useEffect(() => bus.on('editor:new', (opts) => newProject(opts)), [newProject])
  useEffect(() => bus.on('editor:reload', () => reload()), [])
  useEffect(() => bus.on('menu:new', () => { bus.emit('go', 'editor'); newProject() }), [newProject])
  useEffect(() => bus.on('menu:open', () => { bus.emit('go', 'editor'); choose() }), [choose])
  useEffect(() => bus.on('menu:save', () => save()), [save])
  useEffect(() => bus.on('menu:reload', () => reload()), [])
  // A Voz pergunta quais projetos estão abertos (para "Colocar no vídeo").
  useEffect(() => { bus.emit('editor:projects', { live, activeUrl }) }, [live, activeUrl])
  useEffect(() => bus.on('editor:ask', () => bus.emit('editor:projects', { live: liveRef.current, activeUrl: activeRef.current })), [])

  const liveDirs = new Set(live.map((s) => s.dir))
  const draftList = drafts.filter((d) => !liveDirs.has(d.dir))
  const recentList = recents.filter((r) => !liveDirs.has(r.dir))

  return (
    <div className="flex min-h-0 flex-1">
      {/* lista de projetos */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-border">
        <div className="drag flex h-16 shrink-0 items-center border-b border-border px-5">
          <h1 className="font-display text-h3 font-semibold">Editor de vídeo</h1>
        </div>
        <div className="flex flex-col gap-2 p-3">
          <Button variant="brand" className="w-full" onClick={() => newProject()}><Plus />Novo projeto</Button>
          <Button variant="outline" className="w-full" onClick={choose}><FolderOpen />Abrir projeto</Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-2 pb-4">
          <Group title="Abertos agora" empty="Nenhum estúdio aberto">
            {live.map((s) => (
              <Item key={s.url} icon={<Play />} name={s.name} meta={s.draft ? 'Rascunho, não salvo' : shortDir(s.dir) || `porta ${s.port}`}
                active={s.url === activeUrl} onClick={() => show(s.url)} title={s.dir || s.url} />
            ))}
          </Group>
          {draftList.length > 0 && (
            <Group title="Rascunhos">
              {draftList.map((d) => (
                <Item key={d.dir} icon={<Play />} name={d.name} meta="Não salvo" onClick={() => openDir(d.dir)}
                  onRemove={async () => { await window.artify.deleteDraft(d.dir); refreshLists() }} removeTitle="Apagar rascunho" />
              ))}
            </Group>
          )}
          <Group title="Recentes" empty="Os projetos que você abrir aparecem aqui.">
            {recentList.map((r) => (
              <Item key={r.dir} icon={<Folder />} name={r.name} meta={shortDir(r.dir)} onClick={() => openDir(r.dir)} title={r.dir}
                onRemove={async () => { setRecents(await window.artify.removeRecent(r.dir)) }} removeTitle="Tirar da lista" />
            ))}
          </Group>
        </div>
      </aside>

      {/* estúdio */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="drag flex h-16 shrink-0 items-center gap-3 border-b border-border px-5">
          {current ? (
            <>
              <h2 className="truncate text-body-lg font-medium">{current.name}</h2>
              {current.draft && <Badge tone="warning">Rascunho, não salvo</Badge>}
              <div className="no-drag ml-auto flex items-center gap-1">
                {current.draft && <Button size="sm" variant="brand" onClick={save}><Save />Salvar</Button>}
                <Button size="sm" onClick={() => { bus.emit('voice:target', { dir: current.dir }); bus.emit('go', 'voice') }}><Mic />Voz</Button>
                {!current.draft && <Button size="sm" onClick={() => window.artify.showInFinder(current.dir)}><Folder />Pasta</Button>}
                <Button size="sm" onClick={reload} title="Recarregar (⌘R)"><RotateCw />Recarregar</Button>
                <Button size="sm" onClick={stop}><Square />Fechar estúdio</Button>
              </div>
            </>
          ) : <p className="text-sm text-text-tertiary">Nenhum projeto aberto</p>}
        </header>
        <div ref={stage} className="relative min-h-0 flex-1">
          {!current && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center animate-page-in">
              <div className="mb-1 grid size-16 place-items-center rounded-lg border border-brand-border bg-brand-muted text-brand"><Clapperboard className="size-7" /></div>
              <h3 className="font-display text-h2 font-semibold">Nenhum vídeo aberto</h3>
              <p className="max-w-md text-body text-text-secondary">Comece um projeto do zero, abra um card em Meus conteúdos ou peça ao Claude para editar um vídeo. Quando ele abrir o estúdio, a edição aparece aqui sozinha.</p>
              <p className="mt-1 max-w-md rounded-md border border-border bg-surface px-4 py-2.5 text-sm text-text-secondary select-text">Exemplo: <span className="text-text-primary">“edita o vídeo da pasta Vídeos/meu-reels, tira as pausas e põe legenda”</span></p>
              <div className="mt-3 flex gap-2.5">
                <Button variant="brand" size="lg" onClick={() => newProject()}><Plus />Novo projeto</Button>
                <Button variant="outline" size="lg" onClick={choose}>Abrir projeto existente</Button>
              </div>
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 z-10 flex items-center justify-center gap-3 bg-bg/90 text-text-secondary animate-fade-in">
              <Loader2 className="size-5 animate-spin text-brand" />{busy}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function Group({ title, empty, children }) {
  const has = Array.isArray(children) ? children.length > 0 : !!children
  return (
    <div>
      <p className="mb-1.5 px-2 text-overline font-medium tracking-[0.8px] text-text-tertiary uppercase">{title}</p>
      {has ? <div className="flex flex-col gap-0.5">{children}</div> : empty && <p className="px-2 text-caption text-text-tertiary">{empty}</p>}
    </div>
  )
}

function Item({ icon, name, meta, active, onClick, onRemove, removeTitle, title }) {
  return (
    <div className={cn('group relative flex items-center rounded-sm border transition-colors', active ? 'border-border bg-surface' : 'border-transparent hover:bg-muted')}>
      {active && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-[3px] bg-brand" />}
      <button onClick={onClick} title={title} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 p-2 text-left">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-xs border [&_svg]:size-3.5', active ? 'border-brand-border bg-brand-muted text-brand' : 'border-border bg-muted text-text-secondary')}>{icon}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-micro text-text-tertiary">{meta}</span>
        </span>
      </button>
      {onRemove && (
        <button onClick={onRemove} title={removeTitle} className="mr-1.5 hidden size-6 cursor-pointer place-items-center rounded-xs text-text-tertiary group-hover:grid hover:bg-accent-surface hover:text-text-primary"><X className="size-3.5" /></button>
      )}
    </div>
  )
}
