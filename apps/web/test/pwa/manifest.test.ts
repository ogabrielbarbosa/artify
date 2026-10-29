import { describe, expect, it } from 'vitest'
import manifest from '../../src/app/manifest'

describe('manifest', () => {
  const m = manifest()

  it('abre como app, na raiz, com a cor do fundo', () => {
    expect(m).toMatchObject({
      name: 'autor.ai',
      short_name: 'autor.ai',
      lang: 'pt-BR',
      start_url: '/dashboard',
      scope: '/',
      display: 'standalone',
      theme_color: '#09090b',
      background_color: '#09090b',
    })
  })

  it('tem ícones de 192 e 512 e um maskable', () => {
    const icons = m.icons ?? []
    expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    expect(icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true)
    for (const i of icons) expect(i.src).toMatch(/^\/icons\/.+\.png$/)
  })

  it('tem atalhos para Pipeline, Meus posts e Base de conhecimento', () => {
    expect((m.shortcuts ?? []).map((s) => s.url)).toEqual(['/pipeline', '/biblioteca', '/base'])
  })
})
