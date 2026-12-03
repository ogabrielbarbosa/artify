// Gera as imagens do carrossel do Canva: uma janela escondida (offscreen, escala 1) abre a própria
// interface no modo `#render`, desenha uma página por vez em 1080×H com as fontes embutidas e avisa
// quando tudo carregou; aqui a página é fotografada (JPEG 92). Documento do LinkedIn vira um PDF.
'use strict'

const path = require('node:path')
const { BrowserWindow, ipcMain } = require('electron')

const HEIGHT = { '1:1': 1080, '4:5': 1350, '3:4': 1440, '9:16': 1920 }
const jobs = new Map() // webContents.id → { data, waiting }

ipcMain.handle('render:job', (e) => {
  const j = jobs.get(e.sender.id)
  return j ? j.data : null
})
ipcMain.on('render:ready', (e, index, error) => {
  const j = jobs.get(e.sender.id)
  if (j && j.waiting && j.waiting.index === index) (error ? j.waiting.reject(new Error(String(error))) : j.waiting.resolve())
})

/** `{ doc, photos: {id: url}, brand }` → `[{ data: Buffer, width, height }]`, um JPEG por página. */
async function renderPages(data) {
  const height = HEIGHT[data.doc.ratio] || 1350
  const win = new BrowserWindow({
    show: false,
    width: 1080,
    height,
    useContentSize: true,
    frame: false,
    backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, offscreen: true },
  })
  win.webContents.setFrameRate(30)
  const id = win.webContents.id
  jobs.set(id, { data, waiting: null })
  try {
    if (process.env.ARTIFY_DEV_URL) await win.loadURL(process.env.ARTIFY_DEV_URL.replace(/#.*$/, '') + '#render')
    else await win.loadFile(path.join(__dirname, 'ui', 'index.html'), { hash: 'render' })
    const out = []
    for (let i = 0; i < data.doc.pages.length; i++) {
      const ready = new Promise((resolve, reject) => {
        jobs.get(id).waiting = { index: i, resolve, reject }
        setTimeout(() => reject(new Error('A página demorou demais para desenhar.')), 20000)
      })
      win.webContents.send('render:page', i)
      await ready
      await new Promise((r) => setTimeout(r, 120)) // um quadro para o compositor pintar
      const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1080, height })
      const sized = img.getSize().width === 1080 ? img : img.resize({ width: 1080, height, quality: 'best' })
      out.push({ data: sized.toJPEG(92), width: 1080, height })
    }
    return out
  } finally {
    jobs.delete(id)
    win.destroy()
  }
}

/** Um PDF com uma página por imagem (documento do LinkedIn). */
async function toPdf(images) {
  const { PDFDocument } = require('pdf-lib')
  const pdf = await PDFDocument.create()
  for (const im of images) {
    const jpg = await pdf.embedJpg(im.data)
    const page = pdf.addPage([im.width, im.height])
    page.drawImage(jpg, { x: 0, y: 0, width: im.width, height: im.height })
  }
  return Buffer.from(await pdf.save())
}

module.exports = { renderPages, toPdf, HEIGHT }
