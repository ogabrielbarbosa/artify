// Estúdios do HyperFrames: achar os que estão no ar, abrir um projeto e encerrar.
//
// Quem costuma abrir o estúdio é o Claude (skill editor-video: `python3 build.py estudio --sem-abrir`,
// portas a partir de 3002). O app só procura nessas portas e mostra o que achar. O próprio estúdio
// responde em `/__hyperframes_config` com a pasta, o nome e a versão.
'use strict'

const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')

const FIRST_PORT = 3002
const PORT_COUNT = 100
const DEFAULT_HF_VERSION = '0.8.231'

/** PATH do shell de login: o app aberto pelo Dock não herda o PATH do Terminal (nvm, Homebrew, uv). */
let shellPath = null
function resolveShellPath() {
  if (shellPath) return Promise.resolve(shellPath)
  const extras = [
    '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin'),
    path.join(os.homedir(), '.editor-video/node/bin'), path.join(os.homedir(), '.editor-video/bin'),
  ]
  return new Promise((resolve) => {
    const shell = process.env.SHELL || '/bin/zsh'
    execFile(shell, ['-ilc', 'printf "__PATH__%s" "$PATH"'], { timeout: 8000 }, (err, stdout) => {
      const found = !err && String(stdout).split('__PATH__').pop().trim()
      const parts = [...(found ? found.split(':') : []), ...(process.env.PATH || '').split(':'), ...extras]
      shellPath = [...new Set(parts.filter(Boolean))].join(':')
      resolve(shellPath)
    })
  })
}

function portOpen(port, timeout = 250) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port })
    const done = (v) => { s.destroy(); resolve(v) }
    s.setTimeout(timeout, () => done(false))
    s.once('connect', () => done(true))
    s.once('error', () => done(false))
  })
}

async function studioConfig(port, timeout = 3000) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/__hyperframes_config`, { signal: AbortSignal.timeout(timeout) })
    const d = await r.json()
    return d && d.isHyperframes ? d : null
  } catch {
    return null
  }
}

function studioUrl(port, name) {
  return `http://127.0.0.1:${port}/#project/${encodeURIComponent(name)}`
}

/** [{ port, url, name, dir, version, pid }] dos estúdios no ar. */
async function listStudios() {
  const ports = Array.from({ length: PORT_COUNT }, (_, i) => FIRST_PORT + i)
  const open = (await Promise.all(ports.map(async (p) => ((await portOpen(p)) ? p : null)))).filter(Boolean)
  const found = await Promise.all(open.map(async (port) => {
    const cfg = await studioConfig(port)
    if (!cfg) return null
    const name = cfg.projectName || path.basename(cfg.projectDir || '') || `porta ${port}`
    return { port, url: studioUrl(port, name), name, dir: cfg.projectDir || null, version: cfg.version || null, pid: cfg.pid || null }
  }))
  return found.filter(Boolean)
}

/** Versão fixa do HyperFrames no package.json do projeto (a mesma do check e do render). */
function projectHfVersion(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const m = JSON.stringify(pkg.scripts || {}).match(/hyperframes@(\d+\.\d+\.\d+)/)
    if (m) return m[1]
  } catch {}
  return DEFAULT_HF_VERSION
}

function run(cmd, args, cwd, timeout = 600000) {
  return resolveShellPath().then((PATH) => new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout, env: { ...process.env, PATH }, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, out: `${stdout || ''}\n${stderr || ''}`.trim() })
    })
  }))
}

/** Explica o que é a pasta escolhida. */
function inspectFolder(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f))
  if (!has('hyperframes.json') && !has('index.html')) return { kind: 'none' }
  return { kind: has('build.py') ? 'editor-video' : 'hyperframes', built: has('index.html') }
}

function freePort(from) {
  return (async () => {
    for (let p = from; p < from + PORT_COUNT; p++) if (!(await portOpen(p))) return p
    throw new Error('nenhuma porta livre entre 3002 e 3101')
  })()
}

/**
 * Abre o estúdio da pasta. Projeto do editor-video: pelo `build.py estudio --sem-abrir` (cuida da
 * versão e de não duplicar). Outro projeto HyperFrames: `hyperframes preview` em segundo plano.
 */
async function openProject(dir) {
  const info = inspectFolder(dir)
  if (info.kind === 'none') {
    return { ok: false, error: 'Essa pasta não é um projeto de vídeo. Escolha a pasta do projeto (a que tem o projeto.json ou o hyperframes.json).' }
  }
  if (info.kind === 'editor-video') {
    if (!info.built) {
      return { ok: false, error: 'Esse projeto ainda não tem a edição montada. Peça ao Claude para montar o corte primeiro.' }
    }
    const r = await run('python3', ['build.py', 'estudio', '--sem-abrir'], dir)
    const m = r.out.match(/https?:\/\/127\.0\.0\.1:\d+\/#project\/\S+/)
    if (m) return { ok: true, url: m[0] }
    return { ok: false, error: lastLines(r.out) || 'O estúdio não abriu.' }
  }
  const port = await freePort(FIRST_PORT)
  const r = await run('npx', ['--yes', `hyperframes@${projectHfVersion(dir)}`, 'preview', '--background', '--no-open', '--json', '--port', String(port)], dir)
  try {
    const json = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1))
    if (json.ok && json.result && json.result.studioUrl) return { ok: true, url: json.result.studioUrl }
  } catch {}
  return { ok: false, error: lastLines(r.out) || 'O estúdio não abriu.' }
}

/** Encerra só o estúdio deste projeto (nunca o --kill-all, que derruba os outros). */
async function stopStudio(studio) {
  const dir = studio.dir
  if (dir && fs.existsSync(path.join(dir, 'build.py'))) {
    const r = await run('python3', ['build.py', 'estudio', '--parar'], dir, 120000)
    if (r.ok) return { ok: true }
  }
  if (dir && fs.existsSync(dir)) {
    const r = await run('npx', ['--yes', `hyperframes@${studio.version || projectHfVersion(dir)}`, 'preview', '--stop'], dir, 120000)
    if (r.ok && !(await portOpen(studio.port))) return { ok: true }
  }
  if (studio.pid) {
    try { process.kill(studio.pid, 'SIGTERM') } catch {}
    await new Promise((r) => setTimeout(r, 1500))
  }
  return (await portOpen(studio.port)) ? { ok: false, error: `O estúdio na porta ${studio.port} não fechou.` } : { ok: true }
}

/** Cria um projeto em branco (vertical 1080×1920, de Reels) em `parent`, com o próximo "Sem título N" livre. */
async function createBlank(parent, wanted) {
  fs.mkdirSync(parent, { recursive: true })
  const base = String(wanted || '').replace(/[\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  let name
  if (base) {
    name = base
    for (let n = 2; fs.existsSync(path.join(parent, name)); n++) name = `${base} ${n}`
  } else {
    let n = 1
    while (fs.existsSync(path.join(parent, `Sem título ${n}`))) n++
    name = `Sem título ${n}`
  }
  const r = await run('npx', ['--yes', `hyperframes@${DEFAULT_HF_VERSION}`, 'init', name, '--example', 'blank', '--resolution', 'portrait', '--non-interactive', '--skip-skills'], parent, 300000)
  const dir = path.join(parent, name)
  if (!fs.existsSync(path.join(dir, 'index.html'))) return { ok: false, error: lastLines(r.out) || 'Não consegui criar o projeto.' }
  return { ok: true, dir }
}

function lastLines(text, n = 6) {
  return String(text || '').trim().split('\n').slice(-n).join('\n')
}

module.exports = { listStudios, openProject, createBlank, stopStudio, inspectFolder, resolveShellPath, FIRST_PORT, PORT_COUNT }
