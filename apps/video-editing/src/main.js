// artify de desktop: a conta (Meus conteúdos, a pipeline), o editor de vídeo (estúdio do HyperFrames com a
// marca do artify) e a voz com IA (motor do VoiceStudio), numa janela só.
'use strict'

const { app, BrowserWindow, dialog, ipcMain, shell, Menu, nativeImage, session, systemPreferences } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { STUDIO_CSS, STUDIO_JS } = require('./brand')
const studios = require('./studios')
const voice = require('./voice')
const account = require('./account')
const canva = process.env.ARTIFY_DEMO ? require('./canva-demo') : require('./canva').createCanva(account)
const exporter = require('./export')

app.setName('artify')
// Pasta própria do app (recentes e rascunhos), fixa mesmo se o nome do pacote mudar.
app.setPath('userData', path.join(app.getPath('appData'), 'artify-desktop'))

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d+(\/|$)/
// Dev (npm run dev): a interface vem do servidor do Vite, com recarga na hora, em vez de src/ui.
const DEV_URL = process.env.ARTIFY_DEV_URL || ''
const RECENTS_MAX = 12
let win = null

// Projeto novo nasce aqui, como rascunho, até a pessoa escolher onde salvar.
const draftsDir = () => path.join(app.getPath('userData'), 'Rascunhos')
const isDraft = (dir) => !!dir && path.resolve(dir).startsWith(path.resolve(draftsDir()) + path.sep)
function listDrafts() {
  try {
    return fs.readdirSync(draftsDir(), { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(draftsDir(), d.name, 'index.html')))
      .map((d) => ({ dir: path.join(draftsDir(), d.name), name: d.name }))
  } catch {
    return []
  }
}

// ---------------------------------------------------------------- projetos recentes
const recentsFile = () => path.join(app.getPath('userData'), 'recentes.json')
function readRecents() {
  try {
    const list = JSON.parse(fs.readFileSync(recentsFile(), 'utf8'))
    return Array.isArray(list) ? list.filter((r) => r && r.dir && fs.existsSync(r.dir)) : []
  } catch {
    return []
  }
}
function addRecent(dir, name) {
  const list = [{ dir, name: name || path.basename(dir), at: new Date().toISOString() }, ...readRecents().filter((r) => r.dir !== dir)]
  fs.mkdirSync(path.dirname(recentsFile()), { recursive: true })
  fs.writeFileSync(recentsFile(), JSON.stringify(list.slice(0, RECENTS_MAX), null, 2))
}

// ---------------------------------------------------------------- estúdio com a marca
function brand(contents) {
  const inject = () => {
    contents.insertCSS(STUDIO_CSS).catch(() => {})
    contents.executeJavaScript(STUDIO_JS).catch(() => {})
  }
  contents.on('dom-ready', inject)
  contents.on('did-navigate-in-page', inject)
}

function guard(contents) {
  contents.on('will-navigate', (e, url) => { if (!LOCAL.test(url)) { e.preventDefault(); shell.openExternal(url) } })
  contents.setWindowOpenHandler(({ url }) => {
    if (LOCAL.test(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#09090b', autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } } }
    }
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() === 'webview') {
    brand(contents)
    guard(contents)
  }
  // Janela aberta pelo estúdio (ex.: "Window", que solta o player numa janela à parte).
  contents.on('did-create-window', (child) => { brand(child.webContents); guard(child.webContents) })
})

// ---------------------------------------------------------------- janela
function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 960,
    minHeight: 600,
    title: 'artify',
    backgroundColor: '#09090b',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 15 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  })
  // O <webview> só pode carregar o estúdio local, sem Node nem preload.
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    if (!LOCAL.test(params.src || '')) e.preventDefault()
  })
  // Em dev, deixa o Vite recarregar a página (location.reload também passa por aqui).
  win.webContents.on('will-navigate', (e, url) => { if (!(DEV_URL && url.startsWith(DEV_URL))) e.preventDefault() })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, 'ui', 'index.html'))
  win.on('closed', () => { win = null })
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('studios:list', async () => (await studios.listStudios()).map((s) => ({ ...s, draft: isDraft(s.dir) })))
ipcMain.handle('drafts:list', () => listDrafts())
ipcMain.handle('recents:list', () => readRecents().filter((r) => !isDraft(r.dir)))
ipcMain.handle('recents:remove', (_e, dir) => {
  const list = readRecents().filter((r) => r.dir !== dir)
  fs.writeFileSync(recentsFile(), JSON.stringify(list, null, 2))
  return list
})
ipcMain.handle('project:choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Abrir projeto de vídeo',
    buttonLabel: 'Abrir',
    message: 'Escolha a pasta do projeto (a que tem o projeto.json ou o hyperframes.json).',
    properties: ['openDirectory'],
  })
  return r.canceled ? null : r.filePaths[0]
})
ipcMain.handle('project:open', async (_e, dir) => {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.existsSync(dir)) return { ok: false, error: 'Pasta não encontrada.' }
  const r = await studios.openProject(dir)
  if (r.ok && !isDraft(dir)) addRecent(dir)
  return r
})
ipcMain.handle('project:new', async (_e, opts) => {
  const r = await studios.createBlank(draftsDir(), opts && opts.name)
  if (!r.ok) return r
  // Projeto nascido de um card da pipeline: guarda o vínculo na pasta.
  if (opts && opts.card && opts.card.id) {
    fs.writeFileSync(path.join(r.dir, 'artify-card.json'), JSON.stringify({ cardId: opts.card.id, title: opts.card.title || null, createdAt: new Date().toISOString() }, null, 2))
  }
  return studios.openProject(r.dir)
})
// Salvar o rascunho: a pessoa escolhe nome e lugar; o estúdio fecha, a pasta muda de lugar e reabre.
ipcMain.handle('project:save', async (_e, studio) => {
  if (!studio || !isDraft(studio.dir)) return { ok: false, error: 'Esse projeto já está salvo.' }
  const r = await dialog.showSaveDialog(win, {
    title: 'Salvar projeto',
    buttonLabel: 'Salvar',
    nameFieldLabel: 'Nome do projeto:',
    defaultPath: path.join(app.getPath('videos'), studio.name),
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  })
  if (r.canceled || !r.filePath) return { ok: false, canceled: true }
  const dest = r.filePath
  if (fs.existsSync(dest)) return { ok: false, error: `Já existe algo em ${dest}. Escolha outro nome.` }
  await studios.stopStudio(studio)
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    try { fs.renameSync(studio.dir, dest) } catch { fs.cpSync(studio.dir, dest, { recursive: true }); fs.rmSync(studio.dir, { recursive: true, force: true }) }
  } catch (err) {
    await studios.openProject(studio.dir)
    return { ok: false, error: `Não consegui salvar: ${err.message}` }
  }
  const opened = await studios.openProject(dest)
  if (opened.ok) addRecent(dest)
  return { ...opened, dir: dest }
})
// Fechar um rascunho: salvar, apagar ou deixar para depois.
ipcMain.handle('draft:close', async (_e, studio) => {
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    message: `Salvar "${studio.name}" antes de fechar?`,
    detail: 'Se não salvar agora, ele continua em Rascunhos e você salva depois.',
    buttons: ['Salvar…', 'Fechar sem salvar', 'Apagar rascunho', 'Cancelar'],
    defaultId: 0,
    cancelId: 3,
  })
  return ['save', 'keep', 'delete', 'cancel'][r.response]
})
ipcMain.handle('draft:delete', async (_e, dir) => {
  if (!isDraft(dir)) return { ok: false }
  fs.rmSync(dir, { recursive: true, force: true })
  return { ok: true }
})
ipcMain.handle('studio:stop', (_e, studio) => studios.stopStudio(studio))
ipcMain.handle('studio:remember', (_e, studio) => { if (studio && studio.dir && !isDraft(studio.dir) && fs.existsSync(studio.dir)) addRecent(studio.dir, studio.name); return true })
ipcMain.handle('finder:show', (_e, dir) => { if (typeof dir === 'string' && fs.existsSync(dir)) shell.openPath(dir); return true })
ipcMain.handle('app:focus', () => { if (win) { if (win.isMinimized()) win.restore(); win.show() } return true })

// ---------------------------------------------------------------- conta e Meus conteúdos
const wrap = (fn) => async (...args) => {
  try { return { ok: true, data: await fn(...args) } } catch (e) { return { ok: false, error: e.message, code: e.code || null, status: e.status || null } }
}
// Quem entra pelo app passa a ter o Canva ligado: o assistente cria carrossel lá (best-effort).
const enableCanva = (user) => { if (user) canva.enable().catch(() => {}); return user }
ipcMain.handle('account:current', wrap(async () => enableCanva(await account.current())))
ipcMain.handle('account:login', wrap(async (_e, req) => enableCanva(await account.login(req && req.email, req && req.password))))
ipcMain.handle('account:logout', wrap(() => account.logout()))
ipcMain.handle('content:board', wrap(() => account.board()))
ipcMain.handle('content:card', wrap((_e, id) => account.card(String(id || ''))))
ipcMain.handle('web:open', (_e, route) => {
  const r = String(route || '/')
  if (r.startsWith('/')) shell.openExternal(account.webUrl + r)
  return true
})

// ---------------------------------------------------------------- Canva (carrossel)
const str = (v) => String(v || '')
ipcMain.handle('canva:list', wrap(() => canva.list()))
ipcMain.handle('canva:get', wrap((_e, id) => canva.get(str(id))))
ipcMain.handle('canva:create', wrap((_e, id, opts) => canva.create(str(id), opts || {})))
ipcMain.handle('canva:ops', wrap((_e, id, ops, baseRev) => canva.ops(str(id), Array.isArray(ops) ? ops : [], baseRev)))
ipcMain.handle('canva:styles', wrap(() => canva.styles()))
ipcMain.handle('canva:style:save', wrap((_e, name, cardId) => canva.saveStyle(str(name), str(cardId))))
ipcMain.handle('canva:style:delete', wrap((_e, id) => canva.deleteStyle(str(id))))
ipcMain.handle('canva:new-card', wrap((_e, opts) => canva.newCard(opts || {})))
ipcMain.handle('canva:photos', wrap(() => canva.photos()))
ipcMain.handle('canva:photo:upload', wrap((_e, file) => canva.uploadPhoto(file || {})))
// Tirar o fundo (Vision, no Mac): baixa a foto, recorta e sobe o PNG ligado à original.
ipcMain.handle('canva:cutout', wrap((_e, req) => canva.cutout(str(req && req.photoId))))
ipcMain.handle('canva:brand', wrap((_e, platform) => canva.brand(platform === 'linkedin' ? 'linkedin' : 'instagram')))

// Exportar: desenha as páginas e troca a mídia do card (e/ou salva numa pasta do Mac).
let exporting = Promise.resolve()
ipcMain.handle('canva:export', wrap((_e, req) => {
  const run = async () => {
    const { cardId, doc, hash, photos, brand, platform, toCard = true, toFolder = false, title } = req || {}
    const images = await exporter.renderPages({ doc, photos: photos || {}, brand })
    const files = platform === 'linkedin'
      ? [{ kind: 'document', mime: 'application/pdf', data: await exporter.toPdf(images) }]
      : images.map((im) => ({ kind: 'image', mime: 'image/jpeg', data: im.data, width: im.width, height: im.height }))
    // Só para conferir (dev): ARTIFY_EXPORT_DUMP=/pasta grava o que foi gerado.
    if (process.env.ARTIFY_EXPORT_DUMP) files.forEach((f, i) => fs.writeFileSync(path.join(process.env.ARTIFY_EXPORT_DUMP, `${i + 1}.${f.mime === 'application/pdf' ? 'pdf' : 'jpg'}`), f.data))
    let folder = null
    if (toFolder) {
      const r = await dialog.showOpenDialog(win, { title: 'Onde salvar as imagens?', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Salvar aqui' })
      if (!r.canceled && r.filePaths[0]) {
        const base = str(title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'carrossel'
        folder = path.join(r.filePaths[0], base)
        fs.mkdirSync(folder, { recursive: true })
        files.forEach((f, i) => fs.writeFileSync(path.join(folder, f.mime === 'application/pdf' ? `${base}.pdf` : `${String(i + 1).padStart(2, '0')}.jpg`), f.data))
        shell.openPath(folder)
      }
    }
    const result = toCard ? await canva.replaceMedia(str(cardId), files, { hash }) : null
    return { count: files.length, folder, export: result ? result.export : null }
  }
  // Uma exportação por vez (a automática e a manual não se atropelam).
  const next = exporting.then(run, run)
  exporting = next.catch(() => {})
  return next
}))

// Ao vivo: a atividade do card aberto chega ao renderer.
let unwatch = null
ipcMain.handle('canva:watch', (_e, id) => {
  if (unwatch) { unwatch(); unwatch = null }
  if (id) unwatch = canva.watch(str(id), (a) => win && win.webContents.send('canva:activity', { cardId: str(id), ...a }))
  return true
})

// ---------------------------------------------------------------- voz com IA (motor do VoiceStudio)
// Histórico: cada fala gerada fica guardada (wav + texto), para ouvir, baixar ou pôr num vídeo depois.
const vozDir = () => path.join(app.getPath('userData'), 'Voz')
const historyFile = () => path.join(vozDir(), 'historico.json')
const HISTORY_MAX = 200
function readHistory() {
  try {
    const list = JSON.parse(fs.readFileSync(historyFile(), 'utf8'))
    return Array.isArray(list) ? list.filter((h) => fs.existsSync(path.join(vozDir(), h.file))) : []
  } catch {
    return []
  }
}
function writeHistory(list) {
  fs.mkdirSync(vozDir(), { recursive: true })
  const keep = list.slice(0, HISTORY_MAX)
  for (const old of list.slice(HISTORY_MAX)) fs.rmSync(path.join(vozDir(), old.file), { force: true })
  fs.writeFileSync(historyFile(), JSON.stringify(keep, null, 2))
}
const historyItem = (id) => readHistory().find((h) => h.id === id)
const dataUrl = (buf) => `data:audio/wav;base64,${buf.toString('base64')}`

ipcMain.handle('voice:status', async () => ({ ...voice.installed(), running: await voice.healthy(), voxcpm: await voice.voxcpmStatus().catch(() => null) }))
ipcMain.handle('voice:start', () => voice.start())
// Origem de cada voz sua (clonada ou criada por descrição), guardada aqui: o VoiceStudio não distingue.
const profileMetaFile = () => path.join(vozDir(), 'vozes.json')
const readProfileMeta = () => { try { return JSON.parse(fs.readFileSync(profileMetaFile(), 'utf8')) } catch { return {} } }
function setProfileMeta(id, meta) {
  if (!id) return
  const all = readProfileMeta()
  all[id] = { ...(all[id] || {}), ...meta }
  fs.mkdirSync(vozDir(), { recursive: true })
  fs.writeFileSync(profileMetaFile(), JSON.stringify(all, null, 2))
}
ipcMain.handle('voice:voices', wrap(async () => {
  const meta = readProfileMeta()
  return (await voice.listVoices()).map((v) => (v.kind === 'profile' && meta[v.id]
    ? { ...v, desc: meta[v.id].origin === 'design' ? (meta[v.id].description || 'criada por descrição') : 'sua voz clonada', origin: meta[v.id].origin }
    : v))
}))
ipcMain.handle('voice:generate', wrap(async (_e, req) => {
  const r = await voice.generate({ text: req.text, voice: req.voice, kind: req.kind, speed: req.speed, description: req.description })
  // Amostra rápida (ouvir uma voz da biblioteca): não entra no histórico.
  if (req.ephemeral) return { audio: dataUrl(r.wav), duration: r.duration }
  const id = crypto.randomUUID().slice(0, 12)
  const item = {
    id, file: `${id}.wav`, text: String(req.text).trim(), voice: req.voice || null, voiceName: req.voiceName || null,
    kind: req.kind || null, description: req.description || null, speed: Number(req.speed) || 1,
    duration: Math.round(r.duration * 1000) / 1000, createdAt: new Date().toISOString(),
  }
  fs.mkdirSync(vozDir(), { recursive: true })
  fs.writeFileSync(path.join(vozDir(), item.file), r.wav)
  writeHistory([item, ...readHistory()])
  return { ...item, audio: dataUrl(r.wav) }
}))
ipcMain.handle('voice:history', () => readHistory())
ipcMain.handle('voice:history:audio', wrap((_e, id) => {
  const h = historyItem(id)
  if (!h) throw new Error('Essa fala não existe mais.')
  return dataUrl(fs.readFileSync(path.join(vozDir(), h.file)))
}))
ipcMain.handle('voice:history:delete', (_e, id) => {
  const list = readHistory()
  const h = list.find((x) => x.id === id)
  if (h) fs.rmSync(path.join(vozDir(), h.file), { force: true })
  writeHistory(list.filter((x) => x.id !== id))
  return true
})
ipcMain.handle('voice:history:export', wrap(async (_e, id) => {
  const h = historyItem(id)
  if (!h) throw new Error('Essa fala não existe mais.')
  const name = (h.text.slice(0, 40).replace(/[\\/:*?"<>|\n]/g, ' ').trim() || 'narracao') + '.wav'
  const r = await dialog.showSaveDialog(win, { title: 'Salvar áudio', defaultPath: path.join(app.getPath('downloads'), name), buttonLabel: 'Salvar' })
  if (r.canceled || !r.filePath) return null
  fs.copyFileSync(path.join(vozDir(), h.file), r.filePath)
  shell.showItemInFolder(r.filePath)
  return r.filePath
}))
ipcMain.handle('voice:insert', wrap((_e, req) => {
  const h = historyItem(req.historyId)
  if (!h) throw new Error('Gere a narração primeiro.')
  if (typeof req.dir !== 'string' || !fs.existsSync(path.join(req.dir, 'index.html'))) throw new Error('Abra um projeto de vídeo para colocar a narração.')
  const wav = fs.readFileSync(path.join(vozDir(), h.file))
  return voice.insertIntoProject(req.dir, { wav, duration: h.duration }, { start: Math.max(0, Number(req.start) || 0) })
}))
ipcMain.handle('voice:clone', wrap(async (_e, req) => {
  const p = await voice.createProfile({ name: req.name, audio: Buffer.from(req.audio), filename: req.filename || 'gravacao.wav', refText: req.refText || '' })
  setProfileMeta(p && p.id, { origin: 'clone', createdAt: new Date().toISOString() })
  if (p && p.id) voicePreview(p.id, 'profile').catch(() => {}) // a prévia já fica pronta
  return p
}))
ipcMain.handle('voice:design:save', wrap((_e, req) => {
  const h = historyItem(req.historyId)
  if (!h) throw new Error('Gere a amostra da voz primeiro.')
  return voice.createProfile({ name: req.name, audio: fs.readFileSync(path.join(vozDir(), h.file)), filename: 'amostra.wav', refText: h.text })
    .then((p) => { setProfileMeta(p && p.id, { origin: 'design', description: h.description || null, createdAt: new Date().toISOString() }); return p })
}))
// Prévia: a mesma frase em todas as vozes, para comparar. "Ártifai" é como o motor fala "artify" certo.
// Gerada uma vez por voz e guardada; o hash da frase no nome do arquivo refaz tudo se a frase mudar.
const PREVIEW_TEXT = 'O sol é tão amarelo quanto a lua é rosa, do ponto de vista de um flamingo. Por isso o Ártifai é amarelo... ou será que é verde?'
const PREVIEW_TAG = crypto.createHash('sha1').update(PREVIEW_TEXT).digest('hex').slice(0, 8)
const previewFile = (id) => path.join(vozDir(), 'previas', `${String(id).replace(/[^\w-]/g, '_')}-${PREVIEW_TAG}.wav`)
const previewJobs = new Map()
function voicePreview(id, kind) {
  const f = previewFile(id)
  if (fs.existsSync(f)) return Promise.resolve(fs.readFileSync(f))
  if (!previewJobs.has(f)) {
    previewJobs.set(f, voice.generate({ text: PREVIEW_TEXT, voice: id, kind }).then((r) => {
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, r.wav)
      return r.wav
    }).finally(() => previewJobs.delete(f)))
  }
  return previewJobs.get(f)
}
ipcMain.handle('voice:preview', wrap(async (_e, req) => {
  const id = String(req.id)
  const f = previewFile(id)
  if (fs.existsSync(f)) return { audio: dataUrl(fs.readFileSync(f)), sample: true }
  if (req.kind === 'kokoro') return { audio: dataUrl(await voicePreview(id, 'kokoro')), sample: true }
  // Voz sua: o VoxCPM2 leva de segundos a minutos para carregar. Toca já a gravação e deixa a frase pronta para a próxima.
  if (req.generate) voicePreview(id, 'profile').catch(() => {})
  return { audio: dataUrl(await voice.profileAudio(id)), sample: false }
}))
ipcMain.handle('voice:profile:delete', wrap(async (_e, id) => {
  const r = await voice.deleteProfile(String(id))
  fs.rmSync(previewFile(id), { force: true })
  return r
}))
ipcMain.handle('voice:profile:audio', wrap(async (_e, id) => dataUrl(await voice.profileAudio(String(id)))))
ipcMain.handle('voice:voxcpm:install', wrap(() => voice.installVoxcpm()))
ipcMain.handle('voice:models', () => {
  if (!fs.existsSync(voice.VS_APP)) return { ok: false, error: 'O VoiceStudio não está instalado.' }
  shell.openPath(voice.VS_APP)
  return { ok: true }
})
ipcMain.handle('mic:ask', async () => {
  if (process.platform !== 'darwin') return true
  if (systemPreferences.getMediaAccessStatus('microphone') === 'granted') return true
  return systemPreferences.askForMediaAccess('microphone')
})
app.on('will-quit', () => voice.stop())
process.on('exit', () => voice.stop()) // app.exit() pula o will-quit

// ---------------------------------------------------------------- menu (em português)
function buildMenu() {
  const template = [
    { label: 'artify', submenu: [
      { role: 'about', label: 'Sobre o artify' }, { type: 'separator' },
      { role: 'hide', label: 'Ocultar artify' }, { role: 'hideOthers', label: 'Ocultar outros' }, { role: 'unhide', label: 'Mostrar tudo' },
      { type: 'separator' }, { role: 'quit', label: 'Sair do artify' },
    ] },
    { label: 'Arquivo', submenu: [
      { label: 'Novo projeto', accelerator: 'CmdOrCtrl+N', click: () => win && win.webContents.send('menu', 'new') },
      { label: 'Abrir projeto…', accelerator: 'CmdOrCtrl+O', click: () => win && win.webContents.send('menu', 'open') },
      { label: 'Salvar…', accelerator: 'CmdOrCtrl+S', click: () => win && win.webContents.send('menu', 'save') },
      { label: 'Narração com IA…', accelerator: 'CmdOrCtrl+J', click: () => win && win.webContents.send('menu', 'voice') },
      { type: 'separator' }, { role: 'close', label: 'Fechar janela' },
    ] },
    { label: 'Editar', submenu: [
      { role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' },
      { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' },
    ] },
    { label: 'Visualizar', submenu: [
      { label: 'Meus conteúdos', accelerator: 'CmdOrCtrl+1', click: () => win && win.webContents.send('menu', 'go:content') },
      { label: 'Editor de vídeo', accelerator: 'CmdOrCtrl+2', click: () => win && win.webContents.send('menu', 'go:editor') },
      { label: 'Voz', accelerator: 'CmdOrCtrl+3', click: () => win && win.webContents.send('menu', 'go:voice') },
      { label: 'Canva', accelerator: 'CmdOrCtrl+4', click: () => win && win.webContents.send('menu', 'go:canva') },
      { type: 'separator' },
      { label: 'Recarregar estúdio', accelerator: 'CmdOrCtrl+R', click: () => win && win.webContents.send('menu', 'reload') },
      { type: 'separator' }, { role: 'togglefullscreen', label: 'Tela cheia' },
      { role: 'resetZoom', label: 'Tamanho real' }, { role: 'zoomIn', label: 'Aumentar' }, { role: 'zoomOut', label: 'Diminuir' },
      { type: 'separator' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' },
    ] },
    { label: 'Janela', role: 'window', submenu: [{ role: 'minimize', label: 'Minimizar' }, { role: 'zoom', label: 'Zoom' }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(() => {
  // Microfone só para a tela do próprio app (gravar a voz para clonar); o estúdio não pede nada.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(permission === 'media' && wc === (win && win.webContents) && (String(details.requestingUrl || '').startsWith('file://') || (DEV_URL && String(details.requestingUrl || '').startsWith(DEV_URL))))
  })
  studios.resolveShellPath()
  buildMenu()
  const icon = path.join(__dirname, 'assets', 'icon.png')
  if (process.platform === 'darwin' && fs.existsSync(icon) && !app.isPackaged) app.dock.setIcon(nativeImage.createFromPath(icon))
  createWindow()
  app.on('activate', () => { if (!win) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

// Só para conferir o visual sem abrir a janela: ARTIFY_SNAPSHOT=/caminho.png captura a tela e fecha.
if (process.env.ARTIFY_SNAPSHOT) {
  app.whenReady().then(() => {
    if (process.env.ARTIFY_SNAPSHOT_EVAL) win.webContents.once('did-finish-load', () => setTimeout(() => win.webContents.executeJavaScript(process.env.ARTIFY_SNAPSHOT_EVAL), 1500))
  }).then(() => setTimeout(async () => {
    const img = await win.webContents.capturePage()
    fs.writeFileSync(process.env.ARTIFY_SNAPSHOT, img.toPNG())
    app.quit()
  }, Number(process.env.ARTIFY_SNAPSHOT_WAIT || 9000)))
}
