// Gera build/icon.icns e src/assets/icon.png a partir do glifo do artify (roda dentro do Electron).
// Uso: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const glyph = fs.readFileSync(path.join(root, 'src/assets/glyph.txt'), 'utf8').trim()
// Grade de ícone do macOS: quadrado de 824 px com cantos de ~185 px dentro de 1024.
const html = `<html><body style="margin:0;background:transparent;width:1024px;height:1024px;display:grid;place-items:center">
<div style="width:824px;height:824px;border-radius:185px;background:#e4ff57;display:grid;place-items:center;box-shadow:0 10px 24px rgba(0,0,0,.28)">
<svg viewBox="0 0 476.924 537.93" style="width:380px;height:429px" fill="#0b0d02"><path fill-rule="evenodd" d="${glyph}"/></svg></div></body></html>`

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } })
  w.webContents.setZoomFactor(1)
  await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await new Promise((r) => setTimeout(r, 500))
  const img = (await w.webContents.capturePage()).resize({ width: 1024, height: 1024, quality: 'best' })
  const png = path.join(root, 'src/assets/icon.png')
  fs.writeFileSync(png, img.toPNG())
  const set = path.join(root, 'build/icon.iconset')
  fs.rmSync(set, { recursive: true, force: true })
  fs.mkdirSync(set, { recursive: true })
  for (const s of [16, 32, 128, 256, 512]) {
    fs.writeFileSync(path.join(set, `icon_${s}x${s}.png`), img.resize({ width: s, height: s, quality: 'best' }).toPNG())
    fs.writeFileSync(path.join(set, `icon_${s}x${s}@2x.png`), img.resize({ width: s * 2, height: s * 2, quality: 'best' }).toPNG())
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(root, 'build/icon.icns')])
  fs.rmSync(set, { recursive: true, force: true })
  console.log('ok: build/icon.icns e src/assets/icon.png')
  app.quit()
})
