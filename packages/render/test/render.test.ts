import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Brand, RenderInput } from '../src/hash.js'
import { renderSlideSvgs } from '../src/render.js'

let photo: Uint8Array
beforeAll(async () => {
  photo = new Uint8Array(
    await sharp({ create: { width: 192, height: 192, channels: 3, background: '#3366aa' } }).png().toBuffer(),
  )
})

const brand = (o: Partial<Brand> = {}): Brand => ({
  displayName: 'Gabriel Barbosa',
  handle: 'ogabarbosa',
  avatarPng: photo,
  isVerified: false,
  ...o,
})
const input = (o: Partial<RenderInput> = {}): RenderInput => ({
  template: 'classico',
  style: { background: 'branco', accent: 'azul', font: 'inter' },
  brand: brand(),
  slides: [{ title: 'Pare de usar o ChatGPT assim', body: 'O jeito certo em 3 passos.' }],
  cta: null,
  ...o,
})
const snap = async (name: string, svg: string) => {
  expect(svg).toContain('width="1080"')
  expect(svg).toContain('height="1350"')
  await expect(svg).toMatchFileSnapshot(`__snapshots__/${name}.svg`)
}
const LONG = 'Esta é uma explicação comprida que precisa descer a escada de tamanhos para caber na caixa do slide. '

describe('renderSlideSvgs — clássico', () => {
  it('capa curta, meio com destaque, contador e numeração', async () => {
    const { svgs, warnings } = await renderSlideSvgs(
      input({
        slides: [
          { title: 'Pare de usar o ChatGPT assim', body: 'O jeito certo em 3 passos.' },
          { title: 'Passo 1: **contexto**', body: '- Diga quem você é\n- Diga o que quer' },
          { title: 'Passo 2', body: 'Peça o formato da resposta.' },
        ],
      }),
    )
    expect(svgs).toHaveLength(3)
    expect(warnings).toEqual([])
    await snap('classico-capa', svgs[0]!)
    await snap('classico-meio-destaque', svgs[1]!)
    expect(svgs[1]).toContain('#1D9BF0')
  })

  it('texto longo desce a escada; texto enorme corta com aviso no slide certo', async () => {
    const { svgs, warnings } = await renderSlideSvgs(
      input({
        slides: [
          { title: 'Capa', body: '' },
          { title: 'Médio', body: LONG.repeat(5) },
          { title: 'Enorme', body: LONG.repeat(40) },
        ],
      }),
    )
    await snap('classico-escada', svgs[1]!)
    await snap('classico-corte', svgs[2]!)
    expect(warnings).toEqual([{ slide: 3, code: 'body_truncated' }])
  })

  it('acentos, emoji composto, URL comprida e sem foto', async () => {
    const { svgs, warnings } = await renderSlideSvgs(
      input({
        brand: brand({ avatarPng: null }),
        slides: [
          { title: 'Ação, não é opção: ç ã õ é ü', body: 'Bora 🚀 👍🏽 👨‍💻 🇧🇷 ❤️' },
          { title: 'Link', body: `https://exemplo.com/${'caminho/'.repeat(12)}fim` },
        ],
      }),
    )
    expect(warnings).toEqual([])
    await snap('classico-acentos-emoji-sem-foto', svgs[0]!)
    await snap('classico-url', svgs[1]!)
    expect(svgs[0]).not.toContain('data:image/png')
  })

  it('CTA em pílula no último; CTA longo corta em 2 linhas', async () => {
    const { svgs, warnings } = await renderSlideSvgs(
      input({
        slides: [
          { title: 'Capa', body: 'x' },
          { title: 'Fim', body: 'Gostou?' },
        ],
        cta: 'Comenta PAID que eu te mando o passo a passo completo agora mesmo no direct, sem custo nenhum, de verdade, prometo',
      }),
    )
    await snap('classico-cta', svgs[1]!)
    expect(warnings).toEqual([{ slide: 2, code: 'cta_truncated' }])
  })

  it('slide com título vazio usa só o texto; caracteres sem glifo saem com aviso', async () => {
    const { warnings } = await renderSlideSvgs(input({ slides: [{ title: '', body: 'Só o texto 中文' }] }))
    expect(warnings).toEqual([{ slide: 1, code: 'unsupported_chars' }])
  })

  it('determinístico', async () => {
    const a = await renderSlideSvgs(input())
    const b = await renderSlideSvgs(input())
    expect(a.svgs[0]).toBe(b.svgs[0])
  })
})

describe('renderSlideSvgs — tweet', () => {
  it('claro sem verificado, escuro com verificado, CTA como último parágrafo', async () => {
    const light = await renderSlideSvgs(
      input({ template: 'tweet', slides: [{ title: 'A IA não vai te substituir', body: 'Quem usa IA vai.' }] }),
    )
    await snap('tweet-claro', light.svgs[0]!)
    const dark = await renderSlideSvgs(
      input({
        template: 'tweet',
        style: { background: 'preto', accent: 'verde', font: 'lora' },
        brand: brand({ isVerified: true }),
        slides: [
          { title: 'Capa', body: 'x' },
          { title: 'Fim', body: 'É isso.' },
        ],
        cta: 'Comenta PAID',
      }),
    )
    await snap('tweet-escuro-verificado', dark.svgs[1]!)
    expect(dark.svgs[1]).toContain('#0B0B0C')
    expect(light.svgs[0]!.length).not.toBe(dark.svgs[1]!.length)
  })
})
