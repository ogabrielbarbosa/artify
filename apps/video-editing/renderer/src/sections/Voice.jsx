import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AudioLines, Mic, Sparkles, Trash2, Download, Clapperboard, Play, Loader2, Square, Upload, RotateCcw, ShieldCheck,
  Cpu, Plus, FileAudio, X, ChevronRight, ArrowLeft, Pause, Check, CornerUpLeft,
} from 'lucide-react'
import { Badge, Button, Dialog, Empty, Field, Input, PageHeader, Select, Textarea, useToast } from '../components/ui'
import Player from '../components/Player'
import { blobToWav } from '../lib/audio'
import { bus, cn, fmtSec, initials, timeAgo, unwrap } from '../lib/util'

const HUES = ['#e4ff57', '#93b4ff', '#d97757', '#22c55e', '#c084fc', '#f472b6', '#38bdf8', '#facc15']
const hueOf = (id) => HUES[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length]
const READ_TEXT =
  'Oi! Estou gravando a minha voz para o artify. Hoje o dia está bonito, e eu quero contar uma história rápida: ' +
  'aprendi que consistência vale mais do que perfeição. Então, um passo de cada vez, sigo criando, testando e melhorando.'
const LAST_VOICE = 'artify:voice'

const isMine = (v) => v.kind !== 'kokoro'
const typeLabel = (v) => {
  if (!isMine(v)) return String(v.desc || '').replace(/^./, (c) => c.toUpperCase())
  return v.origin === 'design' ? 'Voz criada' : 'Voz clonada'
}

export default function Voice({ active }) {
  const toast = useToast()
  const [status, setStatus] = useState(null)
  const [voices, setVoices] = useState(null)
  const [history, setHistory] = useState([])
  const [openId, setOpenId] = useState(null)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [projects, setProjects] = useState({ live: [], activeUrl: null })
  const [target, setTarget] = useState('')
  const [prefill, setPrefill] = useState(null)
  const booted = useRef(false)
  const preview = usePreview(toast, !!status?.voxcpm?.installed)

  const refresh = useCallback(async () => {
    const [st, vs, hs] = await Promise.all([
      window.artify.voiceStatus(),
      unwrap(window.artify.voiceVoices()).catch(() => []),
      window.artify.voiceHistory(),
    ])
    setStatus(st)
    setVoices(vs)
    setHistory(hs)
    return st
  }, [])

  // Liga o motor na primeira vez que a tela abre.
  useEffect(() => {
    if (!active || booted.current) return
    booted.current = true
    ;(async () => {
      setStatus((s) => ({ ...(s || {}), starting: true }))
      const up = await window.artify.voiceStart()
      if (!up.ok) setStatus({ error: up.error })
      await refresh()
    })()
  }, [active, refresh])
  useEffect(() => { if (!active) preview.stop() }, [active]) // eslint-disable-line react-hooks/exhaustive-deps
  // Instalação do motor de clonagem seguindo com a janela fechada: confere até terminar.
  const installing = status?.voxcpm?.state === 'running'
  useEffect(() => {
    if (!installing) return
    const t = setInterval(refresh, 5000)
    return () => clearInterval(t)
  }, [installing, refresh])

  const lastVoice = () => localStorage.getItem(LAST_VOICE) || 'pf_dora'
  useEffect(() => bus.on('editor:projects', (p) => setProjects(p)), [])
  useEffect(() => { bus.emit('editor:ask') }, [active])
  useEffect(() => bus.on('voice:prefill', (p) => { setPrefill({ ...p, at: Date.now() }); setOpenId(lastVoice()) }), [])
  useEffect(() => bus.on('voice:open', () => setOpenId(lastVoice())), [])
  useEffect(() => bus.on('voice:target', (p) => { setTarget(p.dir); setOpenId(lastVoice()) }), [])

  // A voz aberta sumiu (apagada): volta para a lista.
  const open = openId && voices ? voices.find((v) => v.id === openId) : null
  useEffect(() => { if (openId && voices && !open) setOpenId(null) }, [openId, voices, open])

  function openVoice(id) {
    preview.stop()
    localStorage.setItem(LAST_VOICE, id)
    setOpenId(id)
  }

  const voxReady = !!status?.voxcpm?.installed
  const pill = status?.error ? <Badge tone="error" dot="#ef4444">Motor com problema</Badge>
    : status?.running ? <Badge tone="success" dot="#22c55e">Motor ligado</Badge>
      : <Badge><Loader2 className="size-3 animate-spin" />Ligando o motor</Badge>

  let body
  if (status?.error) {
    body = (
      <Empty icon={<Cpu />} title="O motor de voz não ligou" text={status.error} className="flex-1">
        <Button variant="brand" onClick={() => { booted.current = false; setStatus(null); window.artify.voiceStart().then(refresh) }}>Tentar de novo</Button>
      </Empty>
    )
  } else if (open) {
    body = (
      <VoiceDetail key={open.id} voice={open} voxReady={voxReady} history={history} setHistory={setHistory} preview={preview}
        projects={projects} target={target} setTarget={setTarget} prefill={prefill} toast={toast} refresh={refresh}
        onInstall={() => setCloneOpen('engine')} />
    )
  } else {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[980px] px-6 py-6 animate-page-in">
          <VoiceTable voices={voices} history={history} preview={preview} onOpen={openVoice} />
          <p className="mt-5 flex items-center gap-2 text-caption text-text-tertiary"><ShieldCheck className="size-4" />Tudo roda no seu Mac. Vozes prontas: Kokoro; suas vozes: VoxCPM2. Ambos liberados para uso comercial.</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title={open ? open.name : 'Voz'}
        subtitle={open ? typeLabel(open) : 'Suas vozes e as vozes prontas do artify'}
        left={open && <Button size="icon" className="no-drag" title="Voltar para as vozes" onClick={() => { preview.stop(); setOpenId(null) }}><ArrowLeft /></Button>}>
        {pill}
        {!open && !status?.error && <Button variant="brand" className="ml-2" onClick={() => setCloneOpen(true)}><Plus />Nova voz</Button>}
      </PageHeader>
      {body}
      <CloneDialog open={!!cloneOpen} engineOnly={cloneOpen === 'engine'} status={status} refresh={refresh} toast={toast}
        onClose={() => setCloneOpen(false)}
        onDone={(id) => { setCloneOpen(false); if (id) openVoice(id) }} />
    </>
  )
}

// ---------------------------------------------------------------- prévia (▶ no avatar)
function usePreview(toast, voxReadyNow) {
  const voxReady = useRef(voxReadyNow)
  voxReady.current = voxReadyNow
  const [cache, setCache] = useState({})
  const [loading, setLoading] = useState(null)
  const [playing, setPlaying] = useState(null)
  const el = useRef(null)
  const stop = useCallback(() => { el.current?.pause(); setPlaying(null) }, [])
  const toggle = useCallback(async (v) => {
    if (playing === v.id) return stop()
    stop()
    let src = cache[v.id]
    if (!src) {
      setLoading(v.id)
      try {
        // A frase de prévia na voz (gerada uma vez e guardada). Voz sua ainda sem a frase: a gravação original,
        // e a frase fica pronta em segundo plano (se o motor de clonagem estiver instalado).
        const r = await unwrap(window.artify.voicePreview({ id: v.id, kind: v.kind, generate: voxReady.current }))
        src = r.audio
        if (r.sample) setCache((c) => ({ ...c, [v.id]: src }))
      } catch (e) {
        toast(e.message, 'error')
        return
      } finally { setLoading(null) }
    }
    if (!el.current) el.current = new Audio()
    el.current.src = src
    el.current.onended = () => setPlaying(null)
    el.current.play().then(() => setPlaying(v.id)).catch(() => setPlaying(null))
  }, [cache, playing, stop, toast])
  useEffect(() => () => el.current?.pause(), [])
  return { toggle, stop, loading, playing }
}

function PreviewAvatar({ v, preview, size = 40 }) {
  const c = hueOf(v.id)
  const isPlaying = preview.playing === v.id
  const isLoading = preview.loading === v.id
  return (
    <button onClick={(e) => { e.stopPropagation(); preview.toggle(v) }} title={isPlaying ? 'Parar' : 'Ouvir a voz'}
      className="group/av relative grid shrink-0 cursor-pointer place-items-center rounded-full font-display font-semibold text-bg"
      style={{ width: size, height: size, fontSize: size * 0.36, background: `radial-gradient(circle at 30% 25%, #ffffffcc, ${c} 45%, ${c}99)` }}>
      <span className={cn('transition-opacity', (isPlaying || isLoading) ? 'opacity-0' : 'group-hover/av:opacity-0')}>{initials(v.name)}</span>
      <span className={cn('absolute inset-0 grid place-items-center rounded-full bg-black/55 text-white transition-opacity',
        (isPlaying || isLoading) ? 'opacity-100' : 'opacity-0 group-hover/av:opacity-100')}>
        {isLoading ? <Loader2 className="size-[42%] animate-spin" />
          : isPlaying ? <Pause className="size-[38%]" fill="currentColor" />
            : <Play className="ml-[6%] size-[38%]" fill="currentColor" />}
      </span>
      {isPlaying && <span className="pointer-events-none absolute -inset-1 rounded-full border-2 border-brand animate-pulse" />}
    </button>
  )
}

// ---------------------------------------------------------------- tabela
function VoiceTable({ voices, history, preview, onOpen }) {
  if (!voices) {
    return (
      <div className="flex h-48 items-center justify-center gap-2 text-sm text-text-secondary"><Loader2 className="size-4 animate-spin text-brand" />Carregando as vozes…</div>
    )
  }
  const counts = {}
  for (const h of history) if (h.voice) counts[h.voice] = (counts[h.voice] || 0) + 1
  const rows = [...voices.filter(isMine), ...voices.filter((v) => !isMine(v))]
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="grid grid-cols-[minmax(0,1fr)_200px_120px_32px] items-center gap-4 border-b border-border px-5 py-2.5 text-micro font-medium tracking-wide text-text-tertiary uppercase">
        <span>Voz</span><span>Tipo</span><span>Áudios</span><span />
      </div>
      <div className="stagger">
        {rows.map((v) => (
          <div key={v.id} role="button" tabIndex={0} onClick={() => onOpen(v.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(v.id)}
            className="group grid cursor-pointer grid-cols-[minmax(0,1fr)_200px_120px_32px] items-center gap-4 border-b border-border px-5 py-3 transition-colors last:border-b-0 hover:bg-surface-subtle focus-visible:bg-surface-subtle focus-visible:outline-none">
            <div className="flex min-w-0 items-center gap-3.5">
              <PreviewAvatar v={v} preview={preview} />
              <span className="truncate font-medium">{v.name}</span>
            </div>
            <span>
              <Badge tone={isMine(v) ? 'brand' : 'neutral'}>{isMine(v) && <Mic className="size-3" />}{typeLabel(v)}</Badge>
            </span>
            <span className="text-sm tabular-nums text-text-secondary">{counts[v.id] ? `${counts[v.id]} ${counts[v.id] === 1 ? 'áudio' : 'áudios'}` : '—'}</span>
            <ChevronRight className="size-4 text-text-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary" />
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- página da voz
function VoiceDetail({ voice, voxReady, history, setHistory, preview, projects, target, setTarget, prefill, toast, refresh, onInstall }) {
  const [text, setText] = useState('')
  const [from, setFrom] = useState(null)
  const [speed, setSpeed] = useState(1)
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState(null) // { id, audio } do último gerado
  const [confirm, setConfirm] = useState(false)
  const textRef = useRef(null)
  const needsEngine = isMine(voice) && !voxReady

  useEffect(() => { if (prefill) { setText(prefill.text); setFrom(prefill.cardTitle || null) } }, [prefill])
  const liveWithDir = projects.live.filter((s) => s.dir)
  useEffect(() => {
    if (!target || !liveWithDir.some((s) => s.dir === target)) {
      const act = liveWithDir.find((s) => s.url === projects.activeUrl) || liveWithDir[0]
      if (act) setTarget(act.dir)
    }
  }, [projects]) // eslint-disable-line react-hooks/exhaustive-deps

  const files = history.filter((h) => h.voice === voice.id)

  async function generate() {
    if (!text.trim() || busy || needsEngine) return
    setBusy(true)
    try {
      const r = await unwrap(window.artify.voiceGenerate({ text, voice: voice.id, voiceName: voice.name, kind: voice.kind, speed }))
      setFresh(r)
      setHistory((h) => [r, ...h.filter((x) => x.id !== r.id)])
    } catch (e) {
      toast(e.message, 'error', 9000)
    } finally { setBusy(false) }
  }
  async function insert(item, start) {
    if (!target) return toast('Abra um projeto no Editor de vídeo para colocar a narração.', 'error')
    try {
      const r = await unwrap(window.artify.voiceInsert({ historyId: item.id, dir: target, start }))
      bus.emit('editor:reload')
      toast(`Narração colocada no vídeo (${fmtSec(r.duration)}).`)
    } catch (e) { toast(e.message, 'error') }
  }
  async function exportItem(item) {
    try { const p = await unwrap(window.artify.voiceHistoryExport(item.id)); if (p) toast('Áudio salvo.') } catch (e) { toast(e.message, 'error') }
  }
  async function removeVoice() {
    setConfirm(false)
    try { await unwrap(window.artify.voiceProfileDelete(voice.id)); toast(`Voz “${voice.name}” apagada.`); refresh() } catch (e) { toast(e.message, 'error') }
  }

  const est = Math.max(1, Math.round(text.trim().length / 15))
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-6 px-6 py-6 animate-page-in">
        {/* cabeçalho da voz */}
        <div className="flex items-center gap-4">
          <PreviewAvatar v={voice} preview={preview} size={64} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-h2 font-semibold">{voice.name}</p>
            <p className="mt-0.5 text-sm text-text-secondary">{typeLabel(voice)} · {files.length} {files.length === 1 ? 'áudio' : 'áudios'}</p>
          </div>
          {isMine(voice) && <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 />Apagar voz</Button>}
        </div>

        {/* novo áudio */}
        <section className="rounded-lg border border-border bg-surface p-5 focus-within:border-border-strong">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="font-display text-section font-semibold">Novo áudio</h2>
            {from && <Badge tone="brand">Do card: {from.length > 40 ? `${from.slice(0, 40)}…` : from}<button className="cursor-pointer" onClick={() => setFrom(null)}><X className="size-3" /></button></Badge>}
            {text && <span className="ml-auto text-caption text-text-tertiary">{text.length} letras · ~{est} s</span>}
          </div>
          {needsEngine ? (
            <div className="flex items-center gap-4 rounded-md border border-border bg-bg p-4">
              <Cpu className="size-5 shrink-0 text-brand" />
              <p className="flex-1 text-sm text-text-secondary">Para falar com a sua voz, o artify precisa do motor de clonagem (roda no seu Mac, uns 5 GB).</p>
              <Button variant="brand" onClick={onInstall}>Instalar</Button>
            </div>
          ) : (
            <>
              <Textarea ref={textRef} rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={`O que ${voice.name} vai falar?`}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate() }} className="min-h-[110px] text-body-lg" />
              <div className="mt-4 flex items-center gap-4">
                <span className="text-caption font-medium text-text-secondary">Velocidade</span>
                <input type="range" className="range w-40" min="0.8" max="1.3" step="0.05" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
                <span className="w-12 font-mono text-caption tabular-nums">{speed.toFixed(2).replace('.', ',')}×</span>
                <Button variant="brand" className="ml-auto" loading={busy} onClick={generate} disabled={!text.trim()}>
                  {!busy && <Sparkles />}{busy ? 'Gerando…' : 'Gerar áudio'}<span className="ml-1.5 rounded-xs bg-black/15 px-1.5 py-0.5 text-micro">⌘↵</span>
                </Button>
              </div>
              {busy && <p className="mt-3 text-caption text-text-tertiary">A primeira vez com cada motor leva até 1 minuto.</p>}
            </>
          )}
        </section>

        {/* áudios desta voz */}
        <section>
          <h2 className="mb-3 font-display text-section font-semibold">Áudios <span className="ml-1 text-caption font-normal text-text-tertiary">{files.length}</span></h2>
          {files.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong px-6 py-10 text-center">
              <AudioLines className="size-6 text-text-tertiary" />
              <p className="text-sm text-text-secondary">Os áudios que você gerar com {voice.name} aparecem aqui.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border bg-surface">
              {files.map((h) => (
                <FileRow key={h.id} h={h} fresh={fresh?.id === h.id ? fresh.audio : null} canInsert={liveWithDir.length > 0}
                  projects={liveWithDir} target={target} setTarget={setTarget}
                  onInsert={(start) => insert(h, start)} onExport={() => exportItem(h)}
                  onReuse={() => { setText(h.text); setFrom(null); textRef.current?.focus() }}
                  onDelete={async () => { await window.artify.voiceHistoryDelete(h.id); setHistory((l) => l.filter((x) => x.id !== h.id)) }} />
              ))}
            </div>
          )}
        </section>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Apagar esta voz?"
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Cancelar</Button><Button variant="primary" className="!bg-error !text-white" onClick={removeVoice}>Apagar</Button></>}>
        A voz “{voice.name}” sai da sua lista. As narrações que você já colocou nos vídeos continuam lá.
      </Dialog>
    </div>
  )
}

function FileRow({ h, fresh, canInsert, projects, target, setTarget, onInsert, onExport, onReuse, onDelete }) {
  const [src, setSrc] = useState(fresh)
  const [placing, setPlacing] = useState(false)
  const [start, setStart] = useState(0)
  useEffect(() => { if (fresh) setSrc(fresh) }, [fresh])
  const load = async () => { if (!src) setSrc(await unwrap(window.artify.voiceHistoryAudio(h.id))) }
  return (
    <div className={cn('group border-b border-border px-5 py-4 last:border-b-0', fresh && 'animate-pop-in bg-brand-muted/40')}>
      <div className="flex items-start gap-3">
        {!src && (
          <button onClick={load} title="Ouvir" className="mt-0.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full border border-border-strong text-text-secondary transition-colors hover:border-brand hover:text-brand">
            <Play className="ml-0.5 size-3.5" fill="currentColor" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm text-text-primary">{h.text}</p>
          <p className="mt-1 text-micro text-text-tertiary">{fmtSec(h.duration)} · {timeAgo(h.createdAt)}</p>
        </div>
        <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
          <Button size="icon" title="Usar este texto de novo" onClick={onReuse}><CornerUpLeft /></Button>
          {canInsert && <Button size="icon" title="Colocar no vídeo" onClick={() => setPlacing((p) => !p)}><Clapperboard /></Button>}
          <Button size="icon" title="Salvar arquivo .wav" onClick={onExport}><Download /></Button>
          <Button size="icon" variant="danger" title="Apagar" onClick={onDelete}><Trash2 /></Button>
        </div>
      </div>
      {src && <Player src={src} compact autoPlay className="mt-3" />}
      {placing && (
        <div className="mt-3 flex items-end gap-2 rounded-md border border-border bg-bg p-3 animate-pop-in">
          <Field label="Projeto" className="flex-1"><Select value={target} onChange={(e) => setTarget(e.target.value)}>{projects.map((s) => <option key={s.dir} value={s.dir}>{s.name}</option>)}</Select></Field>
          <Field label="Começa em (s)" className="w-28"><Input type="number" min="0" step="0.1" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Button variant="brand" className="h-10" onClick={() => { onInsert(start); setPlacing(false) }}><Check />Colocar</Button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Nova voz (clonar), em passos
function CloneDialog({ open, engineOnly, status, refresh, toast, onClose, onDone }) {
  const voxReady = !!status?.voxcpm?.installed
  const [step, setStep] = useState(0) // 0 motor · 1 nome · 2 gravar · 3 confirmar
  const [name, setName] = useState('')
  const [rec, setRec] = useState(null) // { wav, url, duration, source: 'mic'|'file' }
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setStep(voxReady ? 1 : 0); setName(''); setRec(null); setConsent(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // Motor instalado no meio do caminho: segue (ou fecha, se só viemos instalar).
  useEffect(() => {
    if (open && step === 0 && voxReady) {
      if (engineOnly) { toast('Motor de clonagem instalado.'); onClose() } else setStep(1)
    }
  }, [open, step, voxReady]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, busy, onClose])

  async function create() {
    setBusy(true)
    try {
      const r = await unwrap(window.artify.voiceClone({ name: name.trim(), audio: rec.wav, filename: 'gravacao.wav', refText: rec.source === 'mic' ? READ_TEXT : '' }))
      await refresh()
      toast(`Pronto! “${name.trim()}” já fala por você.`)
      onDone(r?.id)
    } catch (e) { toast(e.message, 'error', 9000) } finally { setBusy(false) }
  }

  if (!open) return null
  const steps = ['Nome', 'Gravação', 'Confirmar']
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-scrim backdrop-blur-sm animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="relative w-[600px] overflow-hidden rounded-lg border border-border bg-popover shadow-overlay animate-dialog-in">
        <span className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-[radial-gradient(circle,#e4ff5718,transparent_70%)]" />
        <div className="relative flex items-center gap-3 px-6 pt-6">
          <span className="grid size-10 place-items-center rounded-md border border-brand-border bg-brand-muted text-brand"><Mic className="size-5" /></span>
          <div className="flex-1">
            <h3 className="font-display text-h3 font-semibold">{step === 0 ? 'Instalar o motor de clonagem' : 'Clonar minha voz'}</h3>
            <p className="text-caption text-text-tertiary">{step === 0 ? 'Só na primeira vez' : 'Leva menos de um minuto'}</p>
          </div>
          <Button size="icon" title="Fechar" disabled={busy} onClick={onClose}><X /></Button>
        </div>
        {step > 0 && (
          <div className="relative mt-5 flex gap-2 px-6">
            {steps.map((s, i) => (
              <div key={s} className="flex-1">
                <div className={cn('h-1 rounded-pill transition-colors duration-300', i + 1 <= step ? 'bg-brand' : 'bg-accent-surface')} />
                <p className={cn('mt-1.5 text-micro', i + 1 === step ? 'text-text-primary' : 'text-text-tertiary')}>{s}</p>
              </div>
            ))}
          </div>
        )}
        <div key={step} className="relative px-6 py-6 animate-page-in">
          {step === 0 && <EngineStep status={status} refresh={refresh} toast={toast} />}
          {step === 1 && (
            <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) setStep(2) }}>
              <p className="mb-3 text-body text-text-secondary">Como você quer chamar essa voz?</p>
              <Input autoFocus placeholder="Ex.: Minha voz, Gabriel narrador" value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-body-lg" />
              <div className="mt-6 flex justify-end"><Button type="submit" variant="brand" disabled={!name.trim()}>Continuar<ChevronRight /></Button></div>
            </form>
          )}
          {step === 2 && (
            <>
              <Recorder rec={rec} setRec={setRec} toast={toast} />
              <div className="mt-6 flex items-center">
                <Button variant="ghost" onClick={() => setStep(1)}><ArrowLeft />Voltar</Button>
                <Button variant="brand" className="ml-auto" disabled={!rec || rec.duration < 5} onClick={() => setStep(3)}>Continuar<ChevronRight /></Button>
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <div className="flex items-center gap-3 rounded-md border border-border bg-bg p-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-full font-display font-semibold text-bg" style={{ background: `radial-gradient(circle at 30% 25%, #ffffffcc, #e4ff57 45%, #e4ff5799)` }}>{initials(name)}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name.trim()}</p>
                  <p className="text-caption text-text-tertiary">{rec.source === 'mic' ? 'Sua gravação' : 'Arquivo enviado'} · {fmtSec(rec.duration)}</p>
                </div>
              </div>
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-text-secondary">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-[#e4ff57]" />
                Esta é a minha voz, ou tenho autorização da pessoa para cloná-la.
              </label>
              <p className="mt-3 flex items-center gap-2 text-caption text-text-tertiary"><ShieldCheck className="size-4" />Tudo fica no seu Mac. Nada é enviado para fora.</p>
              <div className="mt-6 flex items-center">
                <Button variant="ghost" disabled={busy} onClick={() => setStep(2)}><ArrowLeft />Voltar</Button>
                <Button variant="brand" className="ml-auto" disabled={!consent} loading={busy} onClick={create}>{!busy && <Sparkles />}{busy ? 'Criando a voz…' : 'Criar minha voz'}</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function EngineStep({ status, refresh, toast }) {
  const [installing, setInstalling] = useState(false)
  const vox = status?.voxcpm
  const running = installing || vox?.state === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(async () => { const st = await refresh(); if (st?.voxcpm?.installed || st?.voxcpm?.state === 'failed') setInstalling(false) }, 3000)
    return () => clearInterval(t)
  }, [running, refresh])
  return (
    <div>
      <p className="text-body text-text-secondary">Para clonar vozes, o artify usa o VoxCPM2 (open source, liberado para uso comercial). Ele roda no seu Mac e ocupa uns 5 GB.</p>
      {running ? (
        <div className="mt-6">
          <div className="h-2 overflow-hidden rounded-pill bg-accent-surface"><div className="h-full rounded-pill bg-brand transition-[width] duration-700" style={{ width: `${Math.max(8, Math.round((vox?.progress || 0) * 100))}%` }} /></div>
          <p className="mt-2 text-caption text-text-tertiary">Instalando… pode levar alguns minutos. Pode fechar esta janela, a instalação continua.</p>
        </div>
      ) : (
        <div className="mt-6 flex justify-end">
          <Button variant="brand" onClick={async () => {
            setInstalling(true)
            try { await unwrap(window.artify.voiceVoxcpmInstall()) } catch (e) { toast(e.message, 'error'); setInstalling(false) }
          }}><Download />Instalar agora</Button>
        </div>
      )}
      {vox?.error && !running && <p className="mt-3 text-caption text-error">{vox.error}</p>}
    </div>
  )
}

function Recorder({ rec, setRec, toast }) {
  const [recording, setRecording] = useState(false)
  const [secs, setSecs] = useState(0)
  const [level, setLevel] = useState(0)
  const media = useRef(null)
  const fileInput = useRef(null)

  useEffect(() => () => stopTracks(), []) // eslint-disable-line react-hooks/exhaustive-deps
  function stopTracks() {
    const m = media.current
    if (!m) return
    clearInterval(m.timer)
    cancelAnimationFrame(m.raf)
    m.stream.getTracks().forEach((t) => t.stop())
    m.ctx.close().catch(() => {})
    media.current = null
  }
  async function startRec() {
    const ok = await window.artify.micAsk()
    if (!ok) return toast('O Mac não liberou o microfone. Abra Ajustes do Sistema > Privacidade e Segurança > Microfone e ligue o artify.', 'error', 10000)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      const ctx = new AudioContext()
      const an = ctx.createAnalyser()
      an.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(an)
      const data = new Uint8Array(an.fftSize)
      const mr = new MediaRecorder(stream)
      const chunks = []
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      mr.onstop = async () => {
        const blob = new Blob(chunks, { type: mr.mimeType })
        stopTracks()
        setRecording(false)
        try {
          const { wav, duration } = await blobToWav(blob)
          setRec({ wav, url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), duration, source: 'mic' })
        } catch { toast('Não consegui ler a gravação. Tente de novo.', 'error') }
      }
      const t0 = Date.now()
      const m = { stream, ctx, mr, raf: 0, timer: 0 }
      const loop = () => {
        an.getByteTimeDomainData(data)
        let peak = 0
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
        setLevel(peak)
        m.raf = requestAnimationFrame(loop)
      }
      m.timer = setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000)
        setSecs(s)
        if (s >= 45 && mr.state === 'recording') mr.stop()
      }, 250)
      media.current = m
      loop()
      setSecs(0)
      setRec(null)
      mr.start()
      setRecording(true)
    } catch (e) {
      toast(`Não consegui usar o microfone: ${e.message}`, 'error')
    }
  }
  function stopRec() {
    if (media.current?.mr?.state === 'recording') media.current.mr.stop()
  }
  async function pickFile(f) {
    if (!f) return
    try {
      const { wav, duration } = await blobToWav(f)
      setRec({ wav, url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), duration, source: 'file' })
    } catch { toast('Não consegui ler esse arquivo. Use MP3, WAV ou M4A.', 'error') }
  }

  if (rec && !recording) {
    return (
      <div className="animate-pop-in">
        <div className="mb-3 flex items-center gap-2 text-sm text-text-secondary">
          <FileAudio className="size-4" />{rec.source === 'mic' ? 'Sua gravação' : 'Arquivo enviado'} · {fmtSec(rec.duration)}
          <Button size="xs" className="ml-auto" onClick={() => setRec(null)}><RotateCcw />Refazer</Button>
        </div>
        <Player src={rec.url} />
        {rec.duration < 5
          ? <p className="mt-3 text-caption text-error">Ficou curta demais: grave pelo menos 5 segundos (o ideal é de 15 a 30).</p>
          : <p className="mt-3 text-caption text-text-tertiary">Ouça para conferir: sem ruído no fundo, a voz fica mais parecida com você.</p>}
      </div>
    )
  }
  return (
    <div>
      <p className="mb-3 text-sm text-text-secondary">Leia em voz alta, no seu tom normal, num lugar silencioso:</p>
      <blockquote className="rounded-md border border-border bg-bg p-4 font-display text-body-lg leading-relaxed text-text-primary select-text">{READ_TEXT}</blockquote>
      <div className="mt-5 flex items-center gap-4">
        {recording ? (
          <button onClick={stopRec} title="Parar" className="grid size-14 shrink-0 cursor-pointer place-items-center rounded-full bg-error text-white animate-pulse-ring"><Square className="size-5" fill="currentColor" /></button>
        ) : (
          <button onClick={startRec} title="Gravar" className="grid size-14 shrink-0 cursor-pointer place-items-center rounded-full bg-error/90 text-white shadow-[0_8px_24px_-8px_#ef4444aa] transition-transform hover:scale-105"><Mic className="size-6" /></button>
        )}
        <div className="flex-1">
          <p className="font-mono text-h3 tabular-nums">{String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-pill bg-accent-surface"><div className="h-full rounded-pill bg-brand transition-[width] duration-75" style={{ width: `${recording ? Math.min(100, level * 160) : 0}%` }} /></div>
          <p className="mt-1.5 text-caption text-text-tertiary">{recording ? 'Gravando… clique no quadrado quando terminar.' : 'Clique no microfone para começar.'}</p>
        </div>
      </div>
      {!recording && (
        <div className="mt-5 border-t border-border pt-4">
          <input ref={fileInput} type="file" accept="audio/*,video/*" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
          <button onClick={() => fileInput.current?.click()} className="inline-flex cursor-pointer items-center gap-2 text-sm text-text-secondary hover:text-brand">
            <Upload className="size-4" />Prefiro enviar um áudio ou vídeo meu falando
          </button>
        </div>
      )}
    </div>
  )
}
