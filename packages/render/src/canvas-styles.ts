/**
 * Estilos de sistema do Canva. Coordenadas em 4:5 (1080×1350); `buildPage` adapta às outras
 * proporções. Cores e fontes apontam para o tema (`$text`, `$title`…), então trocar o tema não
 * exige reescrever elemento por elemento.
 */
import type { CanvasElement, CanvasStyle, ImageEl, LayoutTemplate, Role, TextEl } from './canvas.js'

let seq = 0
const id = () => `e_sys${String(++seq).padStart(5, '0')}`

type T = Partial<TextEl> & Pick<TextEl, 'x' | 'y' | 'w' | 'h' | 'size'>
const text = (role: Role | null, t: T): CanvasElement => ({
  id: id(),
  kind: 'text',
  role,
  text: '',
  font: role === 'title' || role === 'cta' ? '$title' : '$body',
  weight: role === 'title' || role === 'cta' ? 700 : 400,
  color: '$text',
  align: 'left',
  valign: 'top',
  line_height: 1.2,
  fit: 'shrink',
  uppercase: false,
  rotate: 0,
  opacity: 1,
  ...t,
})
const profile = (x: number, y: number, w = 888): CanvasElement => ({ id: id(), kind: 'profile', x, y, w, h: 112, rotate: 0, opacity: 1, color: '$text', muted: '$muted', verified: true, variant: 'full' })
/** Só o @ e o selo, com um fio do fim do texto até a borda direita da caixa (padrão: até a borda da página). */
const handle = (x: number, y: number, color = '$text'): CanvasElement => ({ id: id(), kind: 'profile', x, y, w: 1080 - x, h: 48, rotate: 0, opacity: 1, color, muted: color, verified: true, variant: 'handle' })
type I = Partial<ImageEl> & Pick<ImageEl, 'x' | 'y' | 'w' | 'h'>
const image = (i: I): CanvasElement => ({ id: id(), kind: 'image', rotate: 0, opacity: 1, photo_id: null, fit: 'cover', radius: 0, cutout: false, brief: null, slot: null, required: false, pending: null, ...i })
const rect = (x: number, y: number, w: number, h: number, fill: string, radius = 0): CanvasElement => ({ id: id(), kind: 'shape', shape: 'rect', x, y, w, h, fill, radius, rotate: 0, opacity: 1 })
const counter = (t: Partial<T> = {}) => text('counter', { x: 784, y: 1218, w: 200, h: 48, size: 32, text: '{n}/{total}', color: '$muted', align: 'right', fit: 'fixed', ...t })
const bg = { color: '$background', photo_id: null, dim: 0, slot: null, pending: null }
const page = (...elements: CanvasElement[]): LayoutTemplate => ({ background: { ...bg }, elements })

const twitter: CanvasStyle = {
  id: 'twitter',
  name: 'Twitter',
  ratio: '4:5',
  theme: { background: '#FFFFFF', text: '#111111', muted: '#5B5B5B', accent: '#1D9BF0', title_font: 'inter', body_font: 'inter' },
  layouts: {
    cover: page(
      profile(96, 120),
      text('title', { x: 96, y: 300, w: 888, h: 760, size: 76, valign: 'center' }),
      text('kicker', { x: 96, y: 1218, w: 600, h: 48, size: 32, text: 'Arrasta →', color: '$muted', fit: 'fixed' }),
      counter(),
    ),
    content: page(
      profile(96, 120),
      text('title', { x: 96, y: 300, w: 888, h: 250, size: 60, valign: 'bottom' }),
      text('body', { x: 96, y: 580, w: 888, h: 580, size: 44, line_height: 1.3 }),
      counter(),
    ),
    end: page(profile(96, 120), text('cta', { x: 96, y: 330, w: 888, h: 760, size: 68, valign: 'center' }), counter()),
  },
}

const editorial: CanvasStyle = {
  id: 'editorial',
  name: 'Editorial',
  ratio: '4:5',
  theme: { background: '#F6F1E7', text: '#1B1A17', muted: '#6B655B', accent: '#B4532A', title_font: 'playfair-display', body_font: 'lora' },
  layouts: {
    cover: page(
      text('kicker', { x: 120, y: 150, w: 840, h: 48, size: 30, color: '$accent', uppercase: true, weight: 700, fit: 'fixed', text: 'Guia' }),
      text('title', { x: 120, y: 330, w: 840, h: 640, size: 96, line_height: 1.08, valign: 'bottom' }),
      rect(120, 1030, 160, 6, '$accent'),
      text('body', { x: 120, y: 1080, w: 840, h: 140, size: 34, color: '$muted' }),
    ),
    content: page(
      text('counter', { x: 120, y: 130, w: 300, h: 150, size: 110, text: '{n}', color: '$accent', font: '$title', weight: 700, fit: 'fixed' }),
      text('title', { x: 120, y: 320, w: 840, h: 300, size: 64, line_height: 1.1, valign: 'bottom' }),
      text('body', { x: 120, y: 660, w: 840, h: 540, size: 40, line_height: 1.45 }),
    ),
    end: page(
      rect(120, 360, 160, 6, '$accent'),
      text('cta', { x: 120, y: 420, w: 840, h: 600, size: 76, line_height: 1.1 }),
    ),
  },
}

const bold: CanvasStyle = {
  id: 'bold',
  name: 'Bold',
  ratio: '4:5',
  theme: { background: '#111111', text: '#FFFFFF', muted: '#B5B5B5', accent: '#E4FF57', title_font: 'archivo', body_font: 'archivo' },
  layouts: {
    cover: page(
      rect(80, 80, 920, 1190, '$accent', 40),
      text('title', { x: 140, y: 160, w: 800, h: 900, size: 120, line_height: 1.0, color: '#111111', uppercase: true, valign: 'center' }),
      text('kicker', { x: 140, y: 1130, w: 800, h: 60, size: 34, color: '#111111', text: 'Arrasta →', weight: 700, fit: 'fixed' }),
    ),
    content: page(
      text('counter', { x: 80, y: 90, w: 400, h: 60, size: 34, text: '{n}/{total}', color: '$accent', weight: 700, fit: 'fixed' }),
      text('title', { x: 80, y: 200, w: 920, h: 420, size: 84, line_height: 1.02, uppercase: true, valign: 'bottom' }),
      text('body', { x: 80, y: 660, w: 920, h: 560, size: 44, line_height: 1.3, color: '$muted' }),
    ),
    end: page(
      text('cta', { x: 80, y: 250, w: 920, h: 700, size: 104, line_height: 1.0, uppercase: true, valign: 'center' }),
      text('kicker', { x: 80, y: 1100, w: 920, h: 60, size: 34, text: 'Salva e manda pra alguém', fit: 'fixed' }),
    ),
  },
}

const minimal: CanvasStyle = {
  id: 'minimal',
  name: 'Minimal',
  ratio: '4:5',
  theme: { background: '#FFFFFF', text: '#151515', muted: '#8A8A8A', accent: '#151515', title_font: 'dm-sans', body_font: 'dm-sans' },
  layouts: {
    cover: page(
      text('title', { x: 140, y: 380, w: 800, h: 520, size: 72, line_height: 1.15, align: 'center', valign: 'center' }),
      text('kicker', { x: 140, y: 1150, w: 800, h: 44, size: 28, color: '$muted', align: 'center', text: 'Arrasta →', fit: 'fixed' }),
    ),
    content: page(
      text('title', { x: 140, y: 260, w: 800, h: 260, size: 54, line_height: 1.15, valign: 'bottom' }),
      text('body', { x: 140, y: 560, w: 800, h: 560, size: 38, line_height: 1.5, color: '#3A3A3A' }),
      counter({ x: 740, y: 1180, size: 26 }),
    ),
    end: page(text('cta', { x: 140, y: 420, w: 800, h: 500, size: 64, align: 'center', valign: 'center' })),
  },
}

/**
 * Impacto: as capas do Gabriel no Instagram. O @ com selo e um fio dele até a borda no alto (o elemento
 * `handle` desenha o fio); título centralizado em caixa alta (Archivo Expanded Black, apertado), o trecho
 * em `**destaque**` no azul; a linha de apoio (`kicker`, semibold largo) embaixo (`cover`) ou em cima
 * (`cover_lead`) do título; e um personagem recortado subindo do pé da página (`cover`, `cover_lead`) ou
 * uma foto escurecida de fundo (`cover_photo`, fundo escuro enquanto não tem foto).
 */
const topBar = (color = '$text') => [handle(70, 92, color)]
const impactTitle = (t: Partial<T> = {}) =>
  text('title', { x: 40, y: 175, w: 1000, h: 200, size: 102, line_height: 0.95, align: 'center', valign: 'bottom', uppercase: true, ...t })
const impactKicker = (t: Partial<T> = {}) =>
  text('kicker', { x: 60, y: 384, w: 960, h: 66, size: 56, line_height: 1.1, font: '$title', weight: 400, align: 'center', uppercase: true, ...t })
const impactHero = () => image({ x: 40, y: 470, w: 1000, h: 880, fit: 'contain', cutout: true, slot: 'hero', required: true })

const impacto: CanvasStyle = {
  id: 'impacto',
  name: 'Impacto',
  ratio: '4:5',
  theme: { background: '#FFFFFF', text: '#111111', muted: '#5B5B5B', accent: '#1D9BF0', title_font: 'archivo-expanded', body_font: 'inter' },
  layouts: {
    cover: page(impactHero(), ...topBar(), impactTitle(), impactKicker()),
    // A linha de apoio em cima do título ("Os seus clientes sabem / O QUE VOCÊ VENDE?") e, opcional, uma linha menor embaixo.
    cover_lead: page(
      { ...impactHero(), y: 560, h: 790 },
      ...topBar(),
      impactKicker({ y: 210, h: 60, size: 50 }),
      impactTitle({ y: 272, valign: 'top' }),
      text('body', { x: 90, y: 478, w: 900, h: 50, size: 34, line_height: 1.1, font: '$title', align: 'center', uppercase: true }),
    ),
    cover_photo: {
      // Fundo escuro (`$text`): sem foto, o texto branco não some no branco.
      background: { ...bg, color: '$text', slot: 'hero', dim: 35 },
      elements: [...topBar('#FFFFFF'), impactTitle({ color: '#FFFFFF' }), impactKicker({ color: '#FFFFFF' })],
    },
    content: page(
      ...topBar(),
      impactTitle({ y: 190, h: 200, size: 72, line_height: 1.0 }),
      text('body', { x: 90, y: 410, w: 900, h: 290, size: 40, line_height: 1.3, align: 'center' }),
      image({ x: 140, y: 730, w: 800, h: 520, radius: 28, slot: 'hero' }),
      counter({ y: 1272, h: 44, size: 28 }),
    ),
    end: page(
      ...topBar(),
      text('cta', { x: 40, y: 330, w: 1000, h: 470, size: 102, line_height: 0.95, align: 'center', valign: 'bottom', uppercase: true }),
      impactKicker({ y: 814 }),
    ),
  },
}

export const SYSTEM_STYLES: readonly CanvasStyle[] = [twitter, editorial, bold, minimal, impacto]
