import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines, Wand2, Mic, Library, Sparkles, Trash2, Download, Clapperboard, Play, Check, Loader2, Square, Upload,
  RotateCcw, ShieldCheck, Cpu, Plus, FileAudio, X,
} from 'lucide-react'
import { Badge, Button, Dialog, Empty, Field, Input, PageHeader, Segmented, Select, Textarea, useToast } from '../components/ui'
import Player from '../components/Player'
import { blobToWav } from '../lib/audio'
import { bus, cn, fmtSec, initials, timeAgo, unwrap } from '../lib/util'

const TABS = [
  { value: 'generate', label: 'Gerar', icon: <AudioLines /> },
  { value: 'library', label: 'Minhas vozes', icon: <Library /> },
  { value: 'clone', label: 'Clonar voz', icon: <Mic /> },
  { value: 'design', label: 'Criar por descrição', icon: <Wand2 /> },
]
const HUES = ['#e4ff57', '#93b4ff', '#d97757', '#22c55e', '#c084fc', '#f472b6', '#38bdf8', '#facc15']
const hueOf = (id) => HUES[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length]
const READ_TEXT =
  'Oi! Estou gravando a minha voz para o artify. Hoje o dia está bonito, e eu quero contar uma história rápida: ' +
  'aprendi que consistência vale mais do que perfeição. Então, um passo de cada vez, sigo criando, testando e melhorando.'

export default function Voice({ active }) {
  const toast = useToast()
  const [tab, setTab] = useState('generate')
  const [status, setStatus] = useState(null)
  const [voices, setVoices] = useState([])
  const [history, setHistory] = useState([])
  const [voiceId, setVoiceId] = useState(() => localStorage.getItem('artify:voice') || 'pf_dora')
  const [projects, setProjects] = useState({ live: [], activeUrl: null })
  const [target, setTarget] = useState('')
  const [prefill, setPrefill] = useState(null)
  const booted = useRef(false)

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

  // Liga o motor na primeira vez que a aba abre.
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

  useEffect(() => bus.on('editor:projects', (p) => setProjects(p)), [])
  useEffect(() => { bus.emit('editor:ask') }, [active])
  useEffect(() => bus.on('voice:prefill', (p) => { setPrefill({ ...p, at: Date.now() }); setTab('generate') }), [])
  useEffect(() => bus.on('voice:target', (p) => { setTarget(p.dir); setTab('generate') }), [])
  useEffect(() => { localStorage.setItem('artify:voice', voiceId) }, [voiceId])

  const voxReady = !!status?.voxcpm?.installed
  const voice = voices.find((v) => v.id === voiceId) || voices[0]

  const pill = status?.error ? <Badge tone="error" dot="#ef4444">Motor com problema</Badge>
    : status?.running ? <Badge tone="success" dot="#22c55e">Motor ligado</Badge>
      : <Badge><Loader2 className="size-3 animate-spin" />Ligando o motor</Badge>

  return (
    <>
      <PageHeader title="Voz" subtitle="Vozes com IA que rodam no seu Mac">
        <Segmented value={tab} onChange={setTab} options={TABS} />
        <div className="ml-2">{pill}</div>
      </PageHeader>
      {status?.error ? (
        <Empty icon={<Cpu />} title="O motor de voz não ligou" text={status.error} className="flex-1">
          <Button variant="brand" onClick={() => { booted.current = false; setStatus(null); window.artify.voiceStart().then(refresh) }}>Tentar de novo</Button>
        </Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div key={tab} className="mx-auto w-full max-w-[1240px] px-6 py-6 animate-page-in">
            {tab === 'generate' && (
              <Generate voices={voices} voice={voice} setVoiceId={setVoiceId} voxReady={voxReady} history={history} setHistory={setHistory}
                projects={projects} target={target} setTarget={setTarget} prefill={prefill} toast={toast} goTab={setTab} />
            )}
            {tab === 'library' && <LibraryTab voices={voices} voxReady={voxReady} refresh={refresh} toast={toast} onUse={(id) => { setVoiceId(id); setTab('generate') }} goTab={setTab} />}
            {tab === 'clone' && <CloneTab voxReady={voxReady} status={status} refresh={refresh} toast={toast} onDone={(id) => { setVoiceId(id); setTab('library') }} />}
            {tab === 'design' && <DesignTab voxReady={voxReady} status={status} refresh={refresh} toast={toast} setHistory={setHistory} onDone={(id) => { setVoiceId(id); setTab('library') }} />}
          </div>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------- avatar e seletor de voz
function Avatar({ v, size = 36 }) {
  const c = hueOf(v.id)
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-display font-semibold text-bg"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `radial-gradient(circle at 30% 25%, #ffffffcc, ${c} 45%, ${c}99)` }}>
      {initials(v.name)}
    </span>
  )
}
const kindLabel = (v) => (v.kind === 'kokoro' ? 'Pronta' : v.origin === 'design' ? 'Criada' : 'Clonada')

function VoicePicker({ voices, value, onChange, voxReady }) {
  const groups = [['Vozes prontas', voices.filter((v) => v.kind === 'kokoro')], ['Suas vozes', voices.filter((v) => v.kind !== 'kokoro')]]
  return (
    <div className="flex flex-col gap-4">
      {groups.map(([title, list]) => (
        <div key={title}>
          <p className="mb-2 text-caption font-medium text-text-secondary">{title}</p>
          {list.length === 0 ? (
            <p className="rounded-sm border border-dashed border-border px-3 py-3 text-caption text-text-tertiary">Você ainda não tem vozes suas. Clone a sua ou crie uma por descrição.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {list.map((v) => {
                const disabled = v.kind !== 'kokoro' && !voxReady
                return (
                  <button key={v.id} disabled={disabled} onClick={() => onChange(v.id)} title={disabled ? 'Instale o motor de clonagem para usar' : v.desc}
                    className={cn('flex cursor-pointer items-center gap-2.5 rounded-sm border p-2 text-left transition-all disabled:cursor-not-allowed disabled:opacity-40',
                      value === v.id ? 'border-brand bg-brand-muted shadow-[0_0_0_3px_#e4ff571a]' : 'border-border bg-surface hover:border-border-strong')}>
                    <Avatar v={v} size={30} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{v.name}</span>
                      <span className="block truncate text-micro text-text-tertiary">{v.desc}</span>
                    </span>
                    {value === v.id && <Check className="ml-auto size-4 shrink-0 text-brand" />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Gerar
function Generate({ voices, voice, setVoiceId, voxReady, history, setHistory, projects, target, setTarget, prefill, toast, goTab }) {
  const [text, setText] = useState('')
  const [speed, setSpeed] = useState(1)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null) // item do histórico + audio
  const [start, setStart] = useState(0)
  const [from, setFrom] = useState(null)

  useEffect(() => { if (prefill) { setText(prefill.text); setFrom(prefill.cardTitle || null) } }, [prefill])
  const liveWithDir = projects.live.filter((s) => s.dir)
  useEffect(() => {
    if (!target || !liveWithDir.some((s) => s.dir === target)) {
      const act = liveWithDir.find((s) => s.url === projects.activeUrl) || liveWithDir[0]
      if (act) setTarget(act.dir)
    }
  }, [projects]) // eslint-disable-line react-hooks/exhaustive-deps

  async function generate() {
    if (!text.trim() || busy || !voice) return
    setBusy(true)
    try {
      const r = await unwrap(window.artify.voiceGenerate({ text, voice: voice.id, voiceName: voice.name, kind: voice.kind, speed }))
      setResult(r)
      setHistory((h) => [r, ...h.filter((x) => x.id !== r.id)])
    } catch (e) {
      toast(e.message, 'error', 9000)
    } finally {
      setBusy(false)
    }
  }
  async function insert(item) {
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

  const est = Math.max(1, Math.round(text.trim().length / 15))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_420px] gap-6">
      <div className="flex flex-col gap-6">
        <section className="rounded-lg border border-border bg-surface p-5">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="font-display text-section font-semibold">Texto</h2>
            {from && <Badge tone="brand">Do card: {from.length > 40 ? `${from.slice(0, 40)}…` : from}<button className="cursor-pointer" onClick={() => setFrom(null)}><X className="size-3" /></button></Badge>}
            <span className="ml-auto text-caption text-text-tertiary">{text.length} letras · ~{est} s</span>
          </div>
          <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva o que a voz vai falar…"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate() }} className="min-h-[180px] text-body-lg" />
          <p className="mt-2 text-caption text-text-tertiary">Dica: nomes estrangeiros saem melhor escritos como se falam (ex.: “Clôd” para Claude).</p>
        </section>
        <section className="rounded-lg border border-border bg-surface p-5">
          <div className="mb-4 flex items-center">
            <h2 className="font-display text-section font-semibold">Voz</h2>
            <Button size="xs" variant="ghost" className="ml-auto" onClick={() => goTab('clone')}><Plus />Nova voz</Button>
          </div>
          <VoicePicker voices={voices} value={voice?.id} onChange={setVoiceId} voxReady={voxReady} />
          <div className="mt-5 flex items-center gap-4">
            <span className="text-caption font-medium text-text-secondary">Velocidade</span>
            <input type="range" className="range flex-1" min="0.8" max="1.3" step="0.05" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
            <span className="w-12 text-right font-mono text-caption tabular-nums">{speed.toFixed(2).replace('.', ',')}×</span>
          </div>
        </section>
        <Button variant="brand" size="lg" loading={busy} onClick={generate} disabled={!text.trim() || !voice}>
          {!busy && <Sparkles />}{busy ? 'Gerando a voz…' : 'Gerar narração'}<span className="ml-2 rounded-xs bg-black/15 px-1.5 py-0.5 text-micro">⌘↵</span>
        </Button>
      </div>

      <div className="flex flex-col gap-6">
        <section className="rounded-lg border border-border bg-[linear-gradient(180deg,#151517,#111113)] p-5">
          <h2 className="mb-4 font-display text-section font-semibold">Resultado</h2>
          {busy ? (
            <div className="flex h-[132px] flex-col items-center justify-center gap-3 text-sm text-text-secondary">
              <div className="flex h-10 items-end gap-1">{[0, 1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="w-1.5 animate-pulse rounded-full bg-brand" style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${i * 90}ms` }} />)}</div>
              Gerando… a primeira vez com cada motor leva até 1 minuto
            </div>
          ) : result ? (
            <div className="flex flex-col gap-4">
              <Player src={result.audio} autoPlay />
              <p className="line-clamp-2 text-sm text-text-secondary">{result.voiceName} · {fmtSec(result.duration)}</p>
              <div className="rounded-md border border-border bg-bg p-3.5">
                <p className="mb-2.5 text-caption font-medium text-text-secondary">Colocar no vídeo</p>
                {liveWithDir.length ? (
                  <div className="flex items-end gap-2">
                    <Field label="Projeto" className="flex-1"><Select value={target} onChange={(e) => setTarget(e.target.value)}>{liveWithDir.map((s) => <option key={s.dir} value={s.dir}>{s.name}</option>)}</Select></Field>
                    <Field label="Começa em (s)" className="w-24"><Input type="number" min="0" step="0.1" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
                    <Button variant="brand" className="h-10" onClick={() => insert(result)}><Clapperboard />Colocar</Button>
                  </div>
                ) : (
                  <p className="text-caption text-text-tertiary">Abra um projeto no Editor de vídeo para colocar a narração nele.</p>
                )}
              </div>
              <Button variant="outline" onClick={() => exportItem(result)}><Download />Salvar arquivo .wav</Button>
            </div>
          ) : (
            <div className="flex h-[132px] flex-col items-center justify-center gap-2 text-center">
              <AudioLines className="size-7 text-text-tertiary" />
              <p className="text-sm text-text-secondary">Escreva o texto, escolha a voz e gere.</p>
            </div>
          )}
        </section>
        <section className="flex min-h-0 flex-col rounded-lg border border-border bg-surface">
          <div className="flex items-center border-b border-border px-5 py-3.5">
            <h2 className="font-display text-section font-semibold">Histórico</h2>
            <span className="ml-auto text-caption text-text-tertiary">{history.length} {history.length === 1 ? 'fala' : 'falas'}</span>
          </div>
          <div className="flex max-h-[520px] flex-col overflow-y-auto">
            {history.length === 0 && <p className="px-5 py-8 text-center text-caption text-text-tertiary">As falas que você gerar ficam aqui.</p>}
            {history.map((h) => <HistoryRow key={h.id} h={h} onInsert={() => insert(h)} onExport={() => exportItem(h)}
              onDelete={async () => { await window.artify.voiceHistoryDelete(h.id); setHistory((l) => l.filter((x) => x.id !== h.id)); if (result?.id === h.id) setResult(null) }}
              onReuse={() => { setText(h.text); setFrom(null) }} canInsert={liveWithDir.length > 0} />)}
          </div>
        </section>
      </div>
    </div>
  )
}

function HistoryRow({ h, onInsert, onExport, onDelete, onReuse, canInsert }) {
  const [src, setSrc] = useState(null)
  const load = async () => { if (!src) setSrc(await unwrap(window.artify.voiceHistoryAudio(h.id))) }
  return (
    <div className="group border-b border-border px-5 py-3.5 last:border-b-0 hover:bg-surface-subtle">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <button onClick={onReuse} title="Usar este texto" className="line-clamp-2 cursor-pointer text-left text-sm text-text-primary hover:text-brand">{h.text}</button>
          <p className="mt-1 text-micro text-text-tertiary">{h.voiceName || h.voice} · {fmtSec(h.duration)} · {timeAgo(h.createdAt)}</p>
        </div>
        <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
          {canInsert && <Button size="icon" title="Colocar no vídeo" onClick={onInsert}><Clapperboard /></Button>}
          <Button size="icon" title="Salvar arquivo" onClick={onExport}><Download /></Button>
          <Button size="icon" variant="danger" title="Apagar" onClick={onDelete}><Trash2 /></Button>
        </div>
      </div>
      {src ? <Player src={src} compact autoPlay className="mt-2.5" /> : (
        <button onClick={load} className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-caption text-text-secondary hover:text-brand"><Play className="size-3" fill="currentColor" />Ouvir</button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Minhas vozes
function LibraryTab({ voices, voxReady, refresh, toast, onUse, goTab }) {
  const [audio, setAudio] = useState({}) // id -> dataUrl
  const [loading, setLoading] = useState(null)
  const [confirm, setConfirm] = useState(null)

  async function listen(v) {
    if (audio[v.id]) return
    setLoading(v.id)
    try {
      const src = v.kind === 'kokoro'
        ? (await unwrap(window.artify.voiceGenerate({ text: `Oi! Eu sou ${v.name === 'Santa' ? 'o Santa' : v.name === 'Alex' ? 'o Alex' : 'a ' + v.name}, uma das vozes do artify.`, voice: v.id, kind: 'kokoro', ephemeral: true }))).audio
        : await unwrap(window.artify.voiceProfileAudio(v.id))
      setAudio((a) => ({ ...a, [v.id]: src }))
    } catch (e) { toast(e.message, 'error') } finally { setLoading(null) }
  }
  async function remove(v) {
    try { await unwrap(window.artify.voiceProfileDelete(v.id)); toast(`Voz “${v.name}” apagada.`); refresh() } catch (e) { toast(e.message, 'error') }
    setConfirm(null)
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-2 gap-4">
        <NewVoiceCard icon={<Mic />} title="Clonar a sua voz" text="Grave uns 20 segundos lendo um texto e use a sua voz nos vídeos." onClick={() => goTab('clone')} />
        <NewVoiceCard icon={<Wand2 />} title="Criar por descrição" text="Descreva a voz (idade, tom, estilo) e a IA cria uma nova para você." onClick={() => goTab('design')} />
      </div>
      {[['Suas vozes', voices.filter((v) => v.kind !== 'kokoro')], ['Vozes prontas', voices.filter((v) => v.kind === 'kokoro')]].map(([title, list]) => (
        <section key={title}>
          <h2 className="mb-3 font-display text-section font-semibold">{title} <span className="ml-1 text-caption font-normal text-text-tertiary">{list.length}</span></h2>
          {list.length === 0 ? (
            <p className="rounded-md border border-dashed border-border-strong p-6 text-center text-sm text-text-tertiary">Nenhuma ainda. Clone a sua voz ou crie uma por descrição.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 stagger">
              {list.map((v) => (
                <div key={v.id} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong">
                  <div className="flex items-center gap-3">
                    <Avatar v={v} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{v.name}</p>
                      <p className="truncate text-caption text-text-tertiary">{v.desc}</p>
                    </div>
                    <Badge tone={v.kind === 'kokoro' ? 'neutral' : 'brand'}>{kindLabel(v)}</Badge>
                  </div>
                  {audio[v.id] ? <Player src={audio[v.id]} compact autoPlay /> : (
                    <Button variant="subtle" size="sm" loading={loading === v.id} disabled={v.kind !== 'kokoro' && !voxReady && false} onClick={() => listen(v)}><Play fill="currentColor" />Ouvir</Button>
                  )}
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="flex-1" disabled={v.kind !== 'kokoro' && !voxReady} onClick={() => onUse(v.id)}>Usar esta voz</Button>
                    {v.kind !== 'kokoro' && <Button size="icon" variant="danger" title="Apagar voz" onClick={() => setConfirm(v)}><Trash2 /></Button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
      <p className="flex items-center gap-2 text-caption text-text-tertiary"><ShieldCheck className="size-4" />Vozes prontas: Kokoro (Apache-2.0). Suas vozes: VoxCPM2 (Apache-2.0). Ambos liberados para uso comercial e rodam no seu Mac.</p>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title="Apagar esta voz?"
        footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Cancelar</Button><Button variant="primary" className="!bg-error !text-white" onClick={() => remove(confirm)}>Apagar</Button></>}>
        A voz “{confirm?.name}” sai da sua biblioteca. As narrações que você já colocou nos vídeos continuam lá.
      </Dialog>
    </div>
  )
}

function NewVoiceCard({ icon, title, text, onClick }) {
  return (
    <button onClick={onClick} className="group relative flex cursor-pointer items-center gap-4 overflow-hidden rounded-lg border border-border bg-surface p-5 text-left transition-all hover:-translate-y-px hover:border-brand-border hover:shadow-raised">
      <span className="pointer-events-none absolute -top-16 -right-16 size-44 rounded-full bg-[radial-gradient(circle,#e4ff5722,transparent_70%)] opacity-0 transition-opacity group-hover:opacity-100" />
      <span className="grid size-12 shrink-0 place-items-center rounded-md border border-brand-border bg-brand-muted text-brand [&_svg]:size-5">{icon}</span>
      <span>
        <span className="block font-display text-section font-semibold">{title}</span>
        <span className="mt-0.5 block text-sm text-text-secondary">{text}</span>
      </span>
    </button>
  )
}

// ---------------------------------------------------------------- motor de clonagem (VoxCPM2)
function EngineGate({ status, refresh, toast, children }) {
  const [installing, setInstalling] = useState(false)
  const vox = status?.voxcpm
  const running = installing || vox?.state === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(async () => { const st = await refresh(); if (st?.voxcpm?.installed || st?.voxcpm?.state === 'failed') setInstalling(false) }, 3000)
    return () => clearInterval(t)
  }, [running, refresh])
  if (vox?.installed) return children
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-border bg-surface p-8 text-center">
      <div className="mx-auto mb-4 grid size-14 place-items-center rounded-md border border-brand-border bg-brand-muted text-brand"><Cpu className="size-6" /></div>
      <h2 className="font-display text-h3 font-semibold">Instalar o motor de clonagem</h2>
      <p className="mt-2 text-body text-text-secondary">Para clonar e criar vozes, o artify usa o VoxCPM2 (open source, liberado para uso comercial). Ele roda no seu Mac e ocupa uns 5 GB.</p>
      {running ? (
        <div className="mt-6">
          <div className="h-2 overflow-hidden rounded-pill bg-accent-surface"><div className="h-full rounded-pill bg-brand transition-[width] duration-700" style={{ width: `${Math.max(8, Math.round((vox?.progress || 0) * 100))}%` }} /></div>
          <p className="mt-2 text-caption text-text-tertiary">Instalando… pode levar alguns minutos.</p>
        </div>
      ) : (
        <Button variant="brand" size="lg" className="mt-6" onClick={async () => {
          setInstalling(true)
          try { await unwrap(window.artify.voiceVoxcpmInstall()) } catch (e) { toast(e.message, 'error'); setInstalling(false) }
        }}>Instalar agora</Button>
      )}
      {vox?.error && !running && <p className="mt-3 text-caption text-error">{vox.error}</p>}
    </div>
  )
}

// ---------------------------------------------------------------- Clonar voz
function CloneTab({ status, refresh, toast, onDone }) {
  const [name, setName] = useState('')
  const [rec, setRec] = useState(null) // { wav: Uint8Array, url, duration, source: 'mic'|'file' }
  const [recording, setRecording] = useState(false)
  const [secs, setSecs] = useState(0)
  const [level, setLevel] = useState(0)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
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
        try {
          const { wav, duration } = await blobToWav(blob)
          setRec({ wav, url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), duration, source: 'mic' })
        } catch { toast('Não consegui ler a gravação. Tente de novo.', 'error') }
      }
      const t0 = Date.now()
      const loop = () => {
        an.getByteTimeDomainData(data)
        let peak = 0
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
        setLevel(peak)
        media.current.raf = requestAnimationFrame(loop)
      }
      media.current = { stream, ctx, mr, raf: 0, timer: setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000)
        setSecs(s)
        if (s >= 45) mr.state === 'recording' && mr.stop() || setRecording(false)
      }, 250) }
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
    const m = media.current
    if (m?.mr?.state === 'recording') m.mr.stop()
    setRecording(false)
  }
  async function pickFile(f) {
    if (!f) return
    try {
      const { wav, duration } = await blobToWav(f)
      setRec({ wav, url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), duration, source: 'file' })
    } catch { toast('Não consegui ler esse arquivo. Use MP3, WAV ou M4A.', 'error') }
  }
  async function create() {
    setBusy(true)
    try {
      const r = await unwrap(window.artify.voiceClone({ name, audio: rec.wav, filename: 'gravacao.wav', refText: rec.source === 'mic' ? READ_TEXT : '' }))
      await refresh()
      toast(`Voz “${name}” criada. Ela já está em Minhas vozes.`)
      onDone(r?.id)
    } catch (e) { toast(e.message, 'error', 9000) } finally { setBusy(false) }
  }

  const ready = name.trim() && rec && consent && rec.duration >= 5
  return (
    <EngineGate status={status} refresh={refresh} toast={toast}>
      <div className="mx-auto grid max-w-[980px] grid-cols-[minmax(0,1fr)_320px] gap-6">
        <div className="flex flex-col gap-5">
          <Step n={1} title="Dê um nome para a voz">
            <Input placeholder="Ex.: Minha voz, Gabriel narrador" value={name} onChange={(e) => setName(e.target.value)} />
          </Step>
          <Step n={2} title="Grave lendo o texto abaixo" hint="Num lugar silencioso, no seu tom normal. De 15 a 30 segundos é o ideal.">
            <blockquote className="rounded-md border border-border bg-bg p-4 font-display text-body-lg leading-relaxed text-text-primary select-text">{READ_TEXT}</blockquote>
            <div className="mt-4 flex items-center gap-4">
              {recording ? (
                <button onClick={stopRec} className="grid size-14 cursor-pointer place-items-center rounded-full bg-error text-white animate-pulse-ring"><Square className="size-5" fill="currentColor" /></button>
              ) : (
                <button onClick={startRec} className="grid size-14 cursor-pointer place-items-center rounded-full bg-error/90 text-white shadow-[0_8px_24px_-8px_#ef4444aa] transition-transform hover:scale-105"><Mic className="size-6" /></button>
              )}
              <div className="flex-1">
                <p className="font-mono text-h3 tabular-nums">{String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}</p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-pill bg-accent-surface"><div className="h-full rounded-pill bg-brand transition-[width] duration-75" style={{ width: `${recording ? Math.min(100, level * 160) : 0}%` }} /></div>
                <p className="mt-1.5 text-caption text-text-tertiary">{recording ? 'Gravando… clique no quadrado para parar.' : 'Clique no microfone para começar.'}</p>
              </div>
              <input ref={fileInput} type="file" accept="audio/*,video/*" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
              <Button variant="outline" onClick={() => fileInput.current?.click()}><Upload />Enviar arquivo</Button>
            </div>
            {rec && (
              <div className="mt-4 rounded-md border border-border bg-bg p-3.5 animate-pop-in">
                <div className="mb-2 flex items-center gap-2 text-caption text-text-secondary">
                  <FileAudio className="size-4" />{rec.source === 'mic' ? 'Sua gravação' : 'Arquivo enviado'} · {fmtSec(rec.duration)}
                  {rec.duration < 5 && <span className="text-error">curta demais (mínimo 5 s)</span>}
                  <Button size="xs" className="ml-auto" onClick={() => setRec(null)}><RotateCcw />Refazer</Button>
                </div>
                <Player src={rec.url} compact />
              </div>
            )}
          </Step>
          <Step n={3} title="Confirme">
            <label className="flex cursor-pointer items-start gap-3 text-sm text-text-secondary">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-[#e4ff57]" />
              Esta é a minha voz, ou tenho autorização da pessoa para cloná-la.
            </label>
          </Step>
          <Button variant="brand" size="lg" disabled={!ready} loading={busy} onClick={create}>{!busy && <Sparkles />}Criar minha voz</Button>
        </div>
        <aside className="flex flex-col gap-3 self-start rounded-lg border border-border bg-surface p-5 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">Para ficar parecida com você</p>
          <p>• Use o microfone mais perto da boca (o do fone serve).</p>
          <p>• Sem música, TV ou eco no fundo.</p>
          <p>• Leia com a energia que você usa nos vídeos.</p>
          <p>• Pode enviar um trecho de vídeo seu falando sozinho.</p>
          <p className="mt-2 flex items-center gap-2 text-caption text-text-tertiary"><ShieldCheck className="size-4" />Tudo fica no seu Mac. Nada é enviado para fora.</p>
        </aside>
      </div>
    </EngineGate>
  )
}

const Step = ({ n, title, hint, children }) => (
  <section className="rounded-lg border border-border bg-surface p-5">
    <div className="mb-3 flex items-center gap-3">
      <span className="grid size-6 place-items-center rounded-full bg-brand text-micro font-semibold text-brand-foreground">{n}</span>
      <h3 className="font-display text-section font-semibold">{title}</h3>
    </div>
    {hint && <p className="-mt-1 mb-3 text-caption text-text-tertiary">{hint}</p>}
    {children}
  </section>
)

// ---------------------------------------------------------------- Criar por descrição
const PRESETS = [
  'Homem brasileiro, 40 anos, voz grave e calma, tom de locutor',
  'Mulher jovem, animada e sorridente, ritmo rápido de Reels',
  'Narradora madura de documentário, voz suave e pausada',
  'Homem jovem, energético, estilo podcast de negócios',
]
function DesignTab({ status, refresh, toast, setHistory, onDone }) {
  const [desc, setDesc] = useState(PRESETS[0])
  const [text, setText] = useState('Oi! Eu sou a nova voz do seu canal. Vamos criar conteúdo que as pessoas querem ver até o fim?')
  const [busy, setBusy] = useState(false)
  const [sample, setSample] = useState(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  async function gen() {
    setBusy(true)
    try {
      const r = await unwrap(window.artify.voiceGenerate({ text, kind: 'design', description: desc, voiceName: 'Voz por descrição' }))
      setSample(r)
      setHistory((h) => [r, ...h])
    } catch (e) { toast(e.message, 'error', 9000) } finally { setBusy(false) }
  }
  async function save() {
    setSaving(true)
    try {
      const r = await unwrap(window.artify.voiceDesignSave({ historyId: sample.id, name }))
      await refresh()
      toast(`Voz “${name}” salva em Minhas vozes.`)
      onDone(r?.id)
    } catch (e) { toast(e.message, 'error', 9000) } finally { setSaving(false) }
  }

  return (
    <EngineGate status={status} refresh={refresh} toast={toast}>
      <div className="mx-auto grid max-w-[980px] grid-cols-[minmax(0,1fr)_380px] gap-6">
        <div className="flex flex-col gap-5">
          <section className="rounded-lg border border-border bg-surface p-5">
            <h3 className="mb-3 font-display text-section font-semibold">Descreva a voz</h3>
            <Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Gênero, idade, tom, ritmo, emoção…" className="text-body-lg" />
            <div className="mt-3 flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button key={p} onClick={() => setDesc(p)} className={cn('cursor-pointer rounded-pill border px-3 py-1 text-caption transition-colors', desc === p ? 'border-brand-border bg-brand-muted text-brand' : 'border-border text-text-secondary hover:border-border-strong hover:text-text-primary')}>{p}</button>
              ))}
            </div>
          </section>
          <section className="rounded-lg border border-border bg-surface p-5">
            <h3 className="mb-3 font-display text-section font-semibold">Frase de teste</h3>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </section>
          <Button variant="brand" size="lg" loading={busy} disabled={!desc.trim() || !text.trim()} onClick={gen}>{!busy && <Wand2 />}{busy ? 'Criando a voz…' : sample ? 'Gerar outra versão' : 'Gerar amostra'}</Button>
        </div>
        <aside className="flex flex-col gap-4 self-start rounded-lg border border-border bg-[linear-gradient(180deg,#151517,#111113)] p-5">
          <h3 className="font-display text-section font-semibold">Amostra</h3>
          {busy ? (
            <div className="flex h-24 items-center justify-center gap-2 text-sm text-text-secondary"><Loader2 className="size-4 animate-spin text-brand" />Criando… a primeira vez leva até 1 minuto</div>
          ) : sample ? (
            <>
              <Player src={sample.audio} autoPlay />
              <p className="text-caption text-text-tertiary">Gostou? Dê um nome e salve. Cada vez que gerar, sai uma voz um pouco diferente.</p>
              <Field label="Nome da voz"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Locutor grave" /></Field>
              <Button variant="brand" disabled={!name.trim()} loading={saving} onClick={save}><Check />Salvar em Minhas vozes</Button>
            </>
          ) : (
            <p className="py-6 text-center text-sm text-text-secondary">Descreva a voz e gere uma amostra para ouvir.</p>
          )}
        </aside>
      </div>
    </EngineGate>
  )
}
