// Voz com IA: o motor do VoiceStudio (open source, AGPL) roda escondido em 127.0.0.1:3900 e o
// artify só conversa com ele pela API local. O código dele não entra neste repo.
//
// Modelo padrão: Kokoro (Apache-2.0, liberado para uso comercial), pelo mlx-audio do Apple Silicon.
// O OmniVoice, padrão do VoiceStudio, é CC-BY-NC (não comercial) e fica de fora.
// Usado pelo processo principal do app e pelo scripts/voz.mjs (Claude na linha de comando).
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const PORT = Number(process.env.ARTIFY_VOICE_PORT) || 3900
const BASE = `http://127.0.0.1:${PORT}`
const VS_APP = '/Applications/VoiceStudio.app'
const RUNTIME = path.join(os.homedir(), 'Library/Application Support/VoiceStudio/runtime')
const PROJECT = path.join(RUNTIME, 'project')
const PYTHON = path.join(PROJECT, '.venv/bin/python')

/** Vozes brasileiras do Kokoro (hexgrad/Kokoro-82M, VOICES.md). */
const KOKORO_VOICES = [
  { id: 'pf_dora', name: 'Dora', desc: 'feminina' },
  { id: 'pm_alex', name: 'Alex', desc: 'masculina' },
  { id: 'pm_santa', name: 'Santa', desc: 'masculina, grave' },
]

let child = null      // backend que este processo subiu
let starting = null   // promessa de subida em andamento

async function http(method, route, body, timeout = 15000) {
  const r = await fetch(BASE + route, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  })
  const text = await r.text()
  let data = text
  try { data = JSON.parse(text) } catch {}
  if (!r.ok) {
    const detail = data && typeof data === 'object' ? (data.detail?.message || data.detail || data.message || JSON.stringify(data)) : text
    const e = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
    e.status = r.status
    throw e
  }
  return data
}

/** Alguém já ocupa a porta do motor (mesmo respondendo erro, como o 503 enquanto carrega um modelo). */
async function answering() {
  try {
    await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(5000) })
    return true
  } catch (e) {
    return e?.name === 'TimeoutError' // ocupado demais para responder a tempo: está lá
  }
}

async function healthy() {
  try {
    const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) })
    return r.ok
  } catch {
    return false
  }
}

/** O que existe nesta máquina. */
function installed() {
  return { app: fs.existsSync(VS_APP), runtime: fs.existsSync(PYTHON) }
}

function logFile() {
  const dir = path.join(os.homedir(), 'Library/Logs/artify')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'voz-motor.log')
}

/** Liga o motor se ninguém (nem o app do VoiceStudio) já ligou. */
function start({ onLog } = {}) {
  if (starting) return starting
  starting = (async () => {
    if (await healthy()) return { ok: true, owned: !!child }
    // Motor de pé mas ocupado (carregando modelo): espera por ele em vez de subir um segundo,
    // que disputaria a memória e deixaria os dois lentos.
    if (await answering()) {
      const until = Date.now() + 180000
      while (Date.now() < until) {
        if (await healthy()) return { ok: true, owned: !!child }
        await new Promise((r) => setTimeout(r, 1000))
      }
      return { ok: false, error: 'O motor de voz está ocupado e não respondeu. Tente de novo em instantes.' }
    }
    if (!installed().runtime) {
      return { ok: false, error: 'O motor de voz (VoiceStudio) não está instalado. Peça ao Claude para instalar.' }
    }
    const out = fs.openSync(logFile(), 'a')
    child = spawn(PYTHON, ['-m', 'uvicorn', 'main:app', '--app-dir', 'backend', '--host', '127.0.0.1', '--port', String(PORT)], {
      cwd: PROJECT,
      env: { ...process.env, PYTHONUNBUFFERED: '1', HF_HUB_DISABLE_TELEMETRY: '1' },
      stdio: ['ignore', out, out],
    })
    child.once('exit', () => { child = null })
    const deadline = Date.now() + 180000
    while (Date.now() < deadline) {
      if (await healthy()) return { ok: true, owned: true }
      if (!child) break
      if (onLog) onLog('Ligando o motor de voz…')
      await new Promise((r) => setTimeout(r, 1000))
    }
    return { ok: false, error: `O motor de voz não ligou. Detalhes em ${logFile()}` }
  })().finally(() => { starting = null })
  return starting
}

/** Desliga só o motor que este processo ligou. */
function stop() {
  if (child) { try { child.kill('SIGTERM') } catch {} child = null }
}

/** Deixa o Kokoro como motor ativo (só troca se for preciso). */
async function ensureKokoro() {
  const tts = await http('GET', '/engines/tts')
  const active = tts.active || tts.active_id
  const model = tts.model || tts.active_model
  if (active === 'mlx-audio' && (!model || /kokoro/i.test(String(model)))) return
  await http('POST', '/engines/select', { family: 'tts', backend_id: 'mlx-audio', model_id: 'kokoro' })
}

/** Perfis de voz do VoiceStudio (as vozes clonadas e as criadas por descrição). */
async function listProfiles() {
  const rows = await http('GET', '/profiles')
  return (Array.isArray(rows) ? rows : [])
    .filter((p) => p.id !== 'demo0001') // a voz de demonstração dele (inglês)
    .map((p) => ({ id: p.id, name: p.name, desc: 'sua voz', kind: 'profile', language: p.language, createdAt: p.created_at || null }))
}

/** Vozes: as prontas do Kokoro e as suas (perfis). */
async function listVoices() {
  const voices = KOKORO_VOICES.map((v) => ({ ...v, kind: 'kokoro' }))
  try { voices.push(...(await listProfiles())) } catch {}
  return voices
}

/** Pronúncia: nomes que a voz lê errado em português (só no áudio; o texto salvo fica como está). */
const PRONUNCIATION = [[/\bClaude Code\b/g, 'Clôd Côud'], [/\bClaude\b/g, 'Clôd']]
const speakable = (t) => PRONUNCIATION.reduce((s, [re, to]) => s.replace(re, to), t)

/** Motor que fala com cada tipo de voz: Kokoro nas prontas, VoxCPM2 nas suas e no "criar por descrição". */
function modelFor(kind) {
  return kind === 'kokoro' ? 'mlx-audio' : 'voxcpm2'
}

/**
 * Gera a fala (API compatível com a da OpenAI). `kind`: 'kokoro' (voz pronta), 'profile' (sua voz)
 * ou 'design' (voz descrita em `description`). Devolve { wav: Buffer, duration }.
 */
async function generate({ text, voice = 'pf_dora', speed = 1, kind, description }) {
  const clean = String(text || '').trim()
  if (!clean) throw new Error('Escreva o texto da narração.')
  if (clean.length > 4096) throw new Error('Texto longo demais: até 4.096 letras por vez.')
  const up = await start()
  if (!up.ok) throw new Error(up.error)
  const k = kind || (KOKORO_VOICES.some((v) => v.id === voice) ? 'kokoro' : 'profile')
  if (k === 'kokoro') await ensureKokoro()
  else await ensureVoxcpm()
  const body = { model: modelFor(k), input: speakable(clean), voice: k === 'design' ? 'default' : voice, language: 'pt', response_format: 'wav', speed: Number(speed) || 1 }
  if (k === 'design') body.description = String(description || '').trim()
  const r = await fetch(`${BASE}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(1800000), // a primeira vez baixa o modelo
  })
  if (!r.ok) {
    let msg = await r.text()
    try { const j = JSON.parse(msg); msg = j.detail?.message || j.detail || j.error?.message || msg } catch {}
    throw new Error(`O motor de voz recusou: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`)
  }
  const wav = Buffer.from(await r.arrayBuffer())
  return { wav, duration: wavDuration(wav) }
}

/** VoxCPM2 (Apache-2.0): clona e cria voz. Instalado à parte, num ambiente próprio. */
async function voxcpmStatus() {
  try {
    const s = await http('GET', '/engines/sidecar/voxcpm2/install/status')
    const job = s.job || {}
    const steps = job.steps || []
    const done = steps.filter((x) => x.state === 'done' || x.state === 'skipped').length
    return { installed: !!s.installed, state: job.state || null, progress: steps.length ? done / steps.length : 0, error: job.error || null }
  } catch (e) {
    return { installed: false, state: null, progress: 0, error: e.message }
  }
}
async function installVoxcpm() {
  const up = await start()
  if (!up.ok) throw new Error(up.error)
  return http('POST', '/engines/sidecar/voxcpm2/install')
}
async function ensureVoxcpm() {
  const st = await voxcpmStatus()
  if (!st.installed) throw new Error('Para usar as suas vozes, instale o motor de clonagem (VoxCPM2) na aba Voz.')
}

/** Cria uma voz a partir de uma gravação (clonar) ou de um áudio gerado por descrição. */
async function createProfile({ name, audio, filename = 'referencia.wav', refText = '' }) {
  const up = await start()
  if (!up.ok) throw new Error(up.error)
  const nm = String(name || '').trim()
  if (!nm) throw new Error('Dê um nome para a voz.')
  if (!audio || !audio.length) throw new Error('Falta o áudio da voz.')
  const form = new FormData()
  form.append('name', nm)
  form.append('kind', 'clone')
  form.append('language', 'Portuguese')
  if (refText) form.append('ref_text', String(refText))
  form.append('ref_audio', new Blob([audio]), filename)
  const r = await fetch(`${BASE}/profiles`, { method: 'POST', body: form, signal: AbortSignal.timeout(300000) })
  const text = await r.text()
  let data = text
  try { data = JSON.parse(text) } catch {}
  if (!r.ok) throw new Error(`Não consegui salvar a voz: ${data?.detail?.message || data?.detail || text}`)
  return data
}

async function deleteProfile(id) {
  await http('DELETE', `/profiles/${encodeURIComponent(id)}`)
  return true
}

/** O áudio de referência de uma voz (para ouvir na biblioteca). */
async function profileAudio(id) {
  const r = await fetch(`${BASE}/profiles/${encodeURIComponent(id)}/audio`, { signal: AbortSignal.timeout(30000) })
  if (!r.ok) throw new Error('Não achei o áudio dessa voz.')
  return Buffer.from(await r.arrayBuffer())
}

function wavDuration(buf) {
  try {
    // Procura os blocos fmt e data (o cabeçalho nem sempre tem 44 bytes).
    let off = 12, byteRate = 0, dataLen = 0
    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4)
      const len = buf.readUInt32LE(off + 4)
      if (id === 'fmt ') byteRate = buf.readUInt32LE(off + 16)
      if (id === 'data') { dataLen = Math.min(len, buf.length - off - 8); break }
      off += 8 + len + (len % 2)
    }
    return byteRate ? dataLen / byteRate : 0
  } catch {
    return 0
  }
}

/**
 * Coloca a narração no projeto do HyperFrames: grava o áudio em assets/voz e um <audio id="narracao">
 * no index.html (substitui a narração anterior). Aumenta a duração do vídeo se a voz for mais longa.
 */
function insertIntoProject(dir, { wav, duration }, { start = 0 } = {}) {
  const index = path.join(dir, 'index.html')
  if (!fs.existsSync(index)) throw new Error('Esse projeto não tem index.html.')
  const vozDir = path.join(dir, 'assets', 'voz')
  fs.mkdirSync(vozDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const file = `narracao-${stamp}.wav`
  fs.writeFileSync(path.join(vozDir, file), wav)

  let html = fs.readFileSync(index, 'utf8')
  html = html.replace(/\n?[ \t]*<audio[^>]*\bid="narracao"[^>]*>\s*<\/audio>/, '')
  const dur = Math.round(duration * 1000) / 1000
  const tag = `      <audio id="narracao" class="clip" src="assets/voz/${file}" data-start="${start}" data-duration="${dur}" data-track-index="5" data-volume="1"></audio>\n`
  // Entra no fim do elemento raiz (o primeiro data-composition-id="main" ou o primeiro com composição).
  const rootOpen = html.match(/<div[^>]*data-composition-id="main"[^>]*>/) || html.match(/<div[^>]*data-composition-id="[^"]+"[^>]*>/)
  if (!rootOpen) throw new Error('Não achei a composição principal no index.html.')
  const openAt = rootOpen.index + rootOpen[0].length
  const closeAt = matchingClose(html, rootOpen.index)
  if (closeAt < 0) throw new Error('Não consegui ler a composição principal do index.html.')
  html = html.slice(0, closeAt).replace(/\s*$/, '\n') + tag + '    ' + html.slice(closeAt)
  // Duração do vídeo cobre a voz.
  const rootTag = rootOpen[0]
  const m = rootTag.match(/data-duration="([\d.]+)"/)
  const end = start + dur
  if (m && Number(m[1]) < end) {
    const fixed = rootTag.replace(m[0], `data-duration="${Math.ceil(end * 10) / 10}"`)
    html = html.slice(0, rootOpen.index) + fixed + html.slice(openAt)
  }
  fs.writeFileSync(index, html)
  return { file: `assets/voz/${file}`, duration: dur }
}

/** Índice do </div> que fecha o <div> aberto em `from`. */
function matchingClose(html, from) {
  const re = /<div\b[^>]*>|<\/div>/g
  re.lastIndex = from
  let depth = 0, m
  while ((m = re.exec(html))) {
    if (m[0].startsWith('</')) { depth--; if (depth === 0) return m.index }
    else if (!m[0].endsWith('/>')) depth++
  }
  return -1
}

module.exports = { start, stop, healthy, installed, ensureKokoro, listVoices, listProfiles, generate, createProfile, deleteProfile, profileAudio, voxcpmStatus, installVoxcpm, insertIntoProject, wavDuration, KOKORO_VOICES, BASE, VS_APP }
