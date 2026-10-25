// Fumaça do render na imagem do Fly (linux/amd64): 2 slides → JPEG + PDF.
// Uso: node packages/render/scripts/smoke.mjs   (depois do build)
import sharp from 'sharp'
import { DEFAULT_DESIGN, jpegsToPdf, renderDeckSvgs, svgToJpeg } from '../dist/index.js'

const t0 = Date.now()
const { svgs, warnings } = await renderDeckSvgs({
  design: { ...DEFAULT_DESIGN, background: '#F6F1E7', title_font: 'lora', body_font: 'poppins' },
  brand: { displayName: 'Gabriel', handle: 'ogabarbosa', avatarPng: null, isVerified: false },
  slides: [
    { title: 'Ação, não é opção 🚀', body: 'Teste de fumaça do carrossel.' },
    { title: 'Fim', body: 'Comenta **PAID**' },
  ],
  cta: 'Comenta PAID',
})
const jpegs = []
for (const svg of svgs) jpegs.push(await svgToJpeg(svg))
const m = await sharp(jpegs[0]).metadata()
const pdf = await jpegsToPdf(jpegs)
console.log(m.format, m.width, m.height, m.space, m.chromaSubsampling, `pdf=${pdf.length}B`, `warnings=${warnings.length}`, `${Date.now() - t0}ms`, `rss=${Math.round(process.memoryUsage().rss / 1e6)}MB`)
