import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DESIGN, type DeckInput } from '../src/hash.js'
import { jpegsToPdf } from '../src/pdf.js'
import { avatarToPng, svgToJpeg } from '../src/raster.js'
import { renderDeckSvgs } from '../src/render.js'

const input = (n: number): DeckInput => ({
  design: { ...DEFAULT_DESIGN, background: '#F6F1E7', accent: '#7C3AED', title_font: 'montserrat', body_font: 'montserrat' },
  brand: { displayName: 'Ana', handle: 'ana', avatarPng: null, isVerified: false },
  slides: Array.from({ length: n }, (_, i) => ({ title: `Slide ${i + 1}`, body: 'Um texto de exemplo para o slide. '.repeat(6) })),
  cta: 'Comenta PAID',
})

describe('svgToJpeg', () => {
  it('JPEG 1080×1350 sRGB 4:4:4', async () => {
    const { svgs } = await renderDeckSvgs(input(1))
    const m = await sharp(await svgToJpeg(svgs[0]!)).metadata()
    expect(m).toMatchObject({ format: 'jpeg', width: 1080, height: 1350, space: 'srgb', chromaSubsampling: '4:4:4' })
  })

  it('8 slides em menos de 10 s sem estourar a memória', async () => {
    const t0 = Date.now()
    const rss0 = process.memoryUsage().rss
    let peak = rss0
    const { svgs } = await renderDeckSvgs(input(8))
    for (const svg of svgs) {
      await svgToJpeg(svg)
      peak = Math.max(peak, process.memoryUsage().rss)
    }
    expect(Date.now() - t0).toBeLessThan(10_000)
    expect(peak - rss0).toBeLessThan(150 * 1024 * 1024)
  })
})

describe('jpegsToPdf', () => {
  it('uma página 1080×1350 por slide', async () => {
    const { svgs } = await renderDeckSvgs(input(3))
    const jpegs = await Promise.all(svgs.map(svgToJpeg))
    const pdf = await PDFDocument.load(await jpegsToPdf(jpegs))
    expect(pdf.getPageCount()).toBe(3)
    for (const p of pdf.getPages()) expect(p.getSize()).toEqual({ width: 1080, height: 1350 })
  })
})

describe('avatarToPng', () => {
  it('192×192 PNG; entrada inválida → null', async () => {
    const jpg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#ff0000' } }).jpeg().toBuffer()
    const png = await avatarToPng(new Uint8Array(jpg))
    expect(await sharp(png!).metadata()).toMatchObject({ format: 'png', width: 192, height: 192 })
    expect(await avatarToPng(new TextEncoder().encode('não é imagem'))).toBeNull()
  })
})
