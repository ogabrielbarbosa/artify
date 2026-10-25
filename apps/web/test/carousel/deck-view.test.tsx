import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { DEFAULT_DESIGN, type DeckInput } from '@repo/render/hash'
import type { El } from '@repo/render/layout'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditableField } from '../../src/components/carousel/deck/EditableField'
import { elToReact } from '../../src/components/carousel/deck/elToReact'
import { fontFaceCss } from '../../src/components/carousel/deck/fonts.css'
import { SlideView } from '../../src/components/carousel/deck/SlideView'
import { useDeckLayout } from '../../src/lib/render/useDeckLayout'

const FONTS_DIR = resolve(__dirname, '../../../../packages/render/fonts') + '/'

const slideEl: El = {
  type: 'div',
  props: {
    'data-slide': 0,
    style: { display: 'flex', width: 1080, height: 1350, background: '#FFFFFF' },
    children: [
      {
        type: 'div',
        props: {
          'data-field': 'title',
          'data-size': 64,
          'data-width': 920,
          style: { display: 'flex', fontFamily: 'Inter', textAlign: 'left' },
          children: [{ type: 'div', props: { style: { whiteSpace: 'pre', fontSize: 64, lineHeight: '83.2px' }, children: [{ type: 'span', props: { style: { color: '#111111' }, children: 'Capa' } }] } }],
        },
      },
      {
        type: 'div',
        props: { 'data-field': 'body', 'data-size': 48, 'data-width': 920, style: { display: 'flex' }, children: 'Texto' },
      },
      { type: 'img', props: { src: 'https://x/y.jpg', width: 96, height: 96, style: { borderRadius: 48 } } },
    ],
  },
}

describe('elToReact', () => {
  it('mantém data-field e o style do nó', () => {
    const { container } = render(<>{elToReact(slideEl, {})}</>)
    const title = container.querySelector('[data-field="title"]') as HTMLElement
    expect(title).not.toBeNull()
    expect(title.getAttribute('data-size')).toBe('64')
    expect(title.style.fontFamily).toBe('Inter')
    expect(title.style.display).toBe('flex')
    expect(title.textContent).toBe('Capa')
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe('https://x/y.jpg')
    expect(img.getAttribute('width')).toBe('96')
    expect(img.getAttribute('alt')).toBe('')
  })
})

describe('SlideView', () => {
  it('troca o nó do campo em edição pelo editor', () => {
    render(
      <SlideView
        el={slideEl}
        scale={0.5}
        editing={{ slide: 0, field: 'title' }}
        renderEditor={(field) => <textarea aria-label={`editor-${field}`} />}
      />,
    )
    expect(screen.getByLabelText('editor-title')).toBeInTheDocument()
    expect(screen.queryByText('Capa')).toBeNull()
    expect(screen.getByText('Texto')).toBeInTheDocument()
  })

  it('clicar num campo avisa qual', () => {
    const onFieldClick = vi.fn()
    render(<SlideView el={slideEl} scale={0.5} onFieldClick={onFieldClick} />)
    fireEvent.click(screen.getByText('Texto'))
    expect(onFieldClick).toHaveBeenCalledWith('body')
  })

  it('escala a caixa de 1080×1350', () => {
    const { container } = render(<SlideView el={slideEl} scale={0.25} />)
    const box = container.querySelector('[data-deck-slide]') as HTMLElement
    expect(box.style.width).toBe('270px')
    expect(box.style.height).toBe('337.5px')
    expect((box.firstElementChild as HTMLElement).style.transform).toBe('scale(0.25)')
  })
})

describe('fontFaceCss', () => {
  it('gera @font-face de cada fonte e peso', () => {
    const css = fontFaceCss()
    expect(css).toContain("font-family: 'Inter'")
    expect(css).toContain("url('/render/fonts/inter-700.ttf') format('truetype')")
    expect(css).toContain("url('/render/fonts/poppins-400.woff') format('woff')")
    expect(css).toContain('font-display: block')
  })
})

describe('EditableField', () => {
  const base = {
    field: 'title' as const,
    size: 64,
    width: 920,
    font: 'Inter',
    weight: 700 as const,
    lineHeight: 1.3,
    color: '#111111',
    align: 'left' as const,
    maxChars: 200,
  }

  it('conta por grafema', () => {
    render(<EditableField {...base} value="Oi 👋" onChange={() => {}} onExit={() => {}} />)
    expect(screen.getByText('Título · 4/200')).toBeInTheDocument()
  })

  it('colar normaliza \\r\\n e Esc sai', () => {
    const onChange = vi.fn()
    const onExit = vi.fn()
    render(<EditableField {...base} field="body" maxChars={1200} value="" onChange={onChange} onExit={onExit} />)
    const box = screen.getByRole('textbox')
    fireEvent.paste(box, { clipboardData: { getData: () => 'a\r\nb' } })
    expect(onChange).toHaveBeenLastCalledWith('a\nb')
    expect(screen.getByText('Texto · 3/1200')).toBeInTheDocument()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(onExit).toHaveBeenCalled()
  })

  it('CTA usa a etiqueta própria', () => {
    render(<EditableField {...base} field="cta" maxChars={1200} value="Comenta" onChange={() => {}} onExit={() => {}} />)
    expect(screen.getByText('CTA · 7/1200')).toBeInTheDocument()
  })
})

describe('useDeckLayout (sem Worker)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      const file = String(url).split('/').pop()!
      const buf = await readFile(`${FONTS_DIR}${file}`)
      return new Response(new Uint8Array(buf))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('devolve uma árvore por slide', async () => {
    const input: DeckInput = {
      design: DEFAULT_DESIGN,
      brand: { displayName: 'Gabriel', handle: 'ogabarbosa', avatarPng: null, isVerified: false },
      slides: [
        { title: 'Capa', body: 'Um' },
        { title: 'Meio', body: 'Dois' },
      ],
      cta: null,
    }
    const { result } = renderHook(() => useDeckLayout(input))
    await waitFor(() => expect(result.current.ready).toBe(true), { timeout: 10_000 })
    expect(result.current.els).toHaveLength(2)
    expect(result.current.warnings).toEqual(expect.any(Array))
  })
})

describe('foto do avatar e campos vazios', () => {
  const avatarEl: El = {
    type: 'img',
    props: { src: 'https://x/sumiu.jpg', width: 96, height: 96, 'data-avatar': 'GB', 'data-accent': '#1D9BF0', 'data-on-accent': '#000000', style: { borderRadius: 48 } },
  }

  it('URL da foto que falha cai nas iniciais, no destaque', () => {
    const { container } = render(<>{elToReact(avatarEl, {})}</>)
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe('https://x/sumiu.jpg')
    fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    const fallback = screen.getByText('GB')
    expect(fallback.style.background).toBe('rgb(29, 155, 240)')
    expect(fallback.style.color).toBe('rgb(0, 0, 0)')
    expect(fallback.style.borderRadius).toBe('48px')
  })

  it('campo vazio do layout fica clicável e com a dica "Título"', () => {
    const empty: El = {
      type: 'div',
      props: {
        'data-slide': 0,
        style: { display: 'flex', width: 1080, height: 1350 },
        children: [{ type: 'div', props: { 'data-field': 'title', 'data-empty': true, 'data-size': 64, 'data-width': 920, style: { display: 'flex', height: 83.2 }, children: '' } }],
      },
    }
    const onFieldClick = vi.fn()
    const { container } = render(<SlideView el={empty} scale={0.5} onFieldClick={onFieldClick} />)
    const node = container.querySelector('[data-field="title"]')!
    expect(node).toHaveAttribute('data-empty')
    fireEvent.click(node)
    expect(onFieldClick).toHaveBeenCalledWith('title')
    expect(document.head.textContent + document.body.textContent).toContain('[data-field="title"][data-empty]::before{content:"Título"}')
  })
})
