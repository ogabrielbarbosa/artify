// Identidade do artify aplicada por dentro do estúdio do HyperFrames.
//
// O estúdio é um app React com tema em variáveis CSS (Tailwind 4, `light-dark()`), então basta
// forçar o esquema escuro e redefinir as variáveis com as cores do artify (as mesmas de
// `apps/web/src/app/globals.css`). O CSS entra só no documento do estúdio: o vídeo em si roda num
// iframe e nunca é afetado. O script troca o logo, o título e esconde a propaganda do app deles.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

// Glifo do logo (mesmo vetor de apps/web/src/components/shell/Logo.tsx).
const GLYPH = fs.readFileSync(path.join(__dirname, 'assets', 'glyph.txt'), 'utf8').trim()

function fontFace(family, file, weight) {
  const b64 = fs.readFileSync(path.join(__dirname, 'assets', 'fonts', file)).toString('base64')
  return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:${weight};font-style:normal;font-display:swap}`
}

// Fontes embutidas (o estúdio é servido por http://127.0.0.1, que não lê file://).
const FONTS = [
  fontFace('Outfit', 'outfit.woff2', '100 900'),
  fontFace('Roboto', 'roboto-400.woff2', 400),
  fontFace('Roboto', 'roboto-500.woff2', 500),
  fontFace('Roboto', 'roboto-700.woff2', 700),
].join('\n')

const STUDIO_CSS = `
${FONTS}
:root, :root[data-theme], :host {
  color-scheme: dark !important;
  --font-sans: "Roboto", ui-sans-serif, system-ui, sans-serif !important;
  --color-bg-0: #09090b !important;
  --color-surface: #111113 !important;
  --color-input: #0a0a0a !important;
  --color-hover: #ffffff0f !important;
  --color-text-0: #fafafa !important;
  --color-text-2: #e4e4e7 !important;
  --color-text-muted: #9f9fa9 !important;
  --color-text-off: #71717b !important;
  --color-border: #ffffff14 !important;
  --color-border-strong: #ffffff1f !important;
  --color-accent: #e4ff57 !important;
  --color-accent-hover: #ecff85 !important;
  --color-accent-ink: #e4ff57 !important;
  --color-on-accent: #0b0d02 !important;
  --color-brand-gradient-from: #e4ff57 !important;
  --color-brand-gradient-to: #c8e63c !important;
  --color-selection: #93b4ff !important;
  --color-media: #93b4ff !important;
  --color-container: #d97757 !important;
}
::selection { background: #e4ff5740; }
/* Barras de rolagem discretas, como no app web. */
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-thumb { background: #ffffff1f; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-track { background: transparent; }
/* O que o app esconde: propaganda do app deles, troca de tema e a pesquisa de satisfação. */
[title^="Get the free HyperFrames desktop app"],
[title^="Open this project in the HyperFrames desktop app"],
button[aria-label^="Switch to light theme"],
button[aria-label^="Switch to dark theme"],
[role="dialog"][aria-label*="feedback" i] { display: none !important; }
.artify-logo { display: inline-flex; align-items: center; gap: 8px; height: 28px; }
.artify-logo__mark { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 4px; background: #e4ff57; }
.artify-logo__mark svg { width: 11px; height: 13px; fill: #0b0d02; }
.artify-logo__word { font-family: "Outfit", ui-sans-serif, system-ui, sans-serif; font-size: 17px; font-weight: 600; letter-spacing: -0.3px; color: #fafafa; line-height: 1; }
`

// Roda dentro do estúdio. Idempotente: pode ser injetado de novo a cada navegação.
const STUDIO_JS = `(() => {
  if (window.__artifyBrand) { window.__artifyBrand(); return }
  const GLYPH = ${JSON.stringify(GLYPH)}
  const EMBEDDED = window.top === window && !window.opener
  try {
    const key = 'hf-studio-ui-preferences'
    const prefs = JSON.parse(localStorage.getItem(key) || '{}')
    if (prefs.theme !== 'dark') localStorage.setItem(key, JSON.stringify({ ...prefs, theme: 'dark' }))
  } catch {}
  const logo = () => {
    const el = document.createElement('span')
    el.className = 'artify-logo'
    el.setAttribute('aria-label', 'artify')
    el.innerHTML = '<span class="artify-logo__mark"><svg viewBox="0 0 476.924 537.93"><path fill-rule="evenodd" d="' + GLYPH + '"/></svg></span>'
      + '<span class="artify-logo__word">artify</span>'
    return el
  }
  const TEXT = [[/HyperFrames Studio/g, 'artify'], [/HyperFrames/g, 'artify'], [/Hyperframes/g, 'artify']]
  const apply = () => {
    if (document.documentElement.dataset.theme) delete document.documentElement.dataset.theme
    if (!/artify/.test(document.title)) document.title = document.title.replace(/HyperFrames Studio|HyperFrames/, 'artify') || 'artify'
    // Propaganda do app deles: some antes de o texto ser trocado.
    for (const el of document.querySelectorAll('[title*="desktop app" i]')) el.style.setProperty('display', 'none', 'important')
    // Logo e nome do projeto já estão na barra do app: dentro da janela some o grupo todo;
    // numa janela solta (botão "Window"), o logo do HyperFrames vira o do artify.
    for (const svg of document.querySelectorAll('svg[aria-label="Hyperframes"]')) {
      if (EMBEDDED && svg.parentElement) svg.parentElement.style.setProperty('display', 'none', 'important')
      else svg.replaceWith(logo())
    }
    for (const el of document.querySelectorAll('[title*="HyperFrames"],[aria-label*="HyperFrames"]')) {
      for (const a of ['title', 'aria-label']) {
        const v = el.getAttribute(a)
        if (v) el.setAttribute(a, TEXT.reduce((s, [re, to]) => s.replace(re, to), v))
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n
    while ((n = walker.nextNode())) {
      if (/Hyper[Ff]rames/.test(n.nodeValue) && !n.parentElement?.closest('textarea,[contenteditable],pre,code,.cm-editor')) {
        n.nodeValue = TEXT.reduce((s, [re, to]) => s.replace(re, to), n.nodeValue)
      }
    }
  }
  let queued = false
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; apply() }) } }
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-theme', 'title', 'aria-label'] })
  window.__artifyBrand = apply
  apply()
})()`

module.exports = { STUDIO_CSS, STUDIO_JS, GLYPH }
