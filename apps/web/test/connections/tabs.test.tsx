import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../../next.config'

const nav = vi.hoisted(() => ({ pathname: '/conexoes' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

import { CONNECTIONS_TABS, ConnectionsTabs } from '../../src/components/connections/ConnectionsTabs'

// F — Conexões em abas-rota.
describe('ConnectionsTabs', () => {
  beforeEach(() => {
    nav.pathname = '/conexoes'
  })

  it('três abas, cada uma uma rota (Inspiração foi para a Base de conhecimento)', () => {
    expect(CONNECTIONS_TABS).toEqual([
      { href: '/conexoes', label: 'Minhas redes' },
      { href: '/conexoes/assistente', label: 'Assistente' },
      { href: '/conexoes/coletas', label: 'Coletas' },
    ])
    render(<ConnectionsTabs />)
    for (const t of CONNECTIONS_TABS) expect(screen.getByRole('link', { name: t.label })).toHaveAttribute('href', t.href)
  })

  it('Minhas redes só na raiz; as outras pela rota', () => {
    render(<ConnectionsTabs />)
    expect(screen.getByRole('link', { name: 'Minhas redes' })).toHaveAttribute('aria-current', 'page')
    nav.pathname = '/conexoes/assistente'
    render(<ConnectionsTabs />)
    const links = screen.getAllByRole('link', { name: 'Minhas redes' })
    expect(links[1]).not.toHaveAttribute('aria-current')
    expect(screen.getAllByRole('link', { name: 'Assistente' })[1]).toHaveAttribute('aria-current', 'page')
  })
})

describe('redirects do /conectar', () => {
  it('/conectar → /conexoes/assistente e /conectar/redes → /conexoes, temporários (a query segue)', async () => {
    const r = await nextConfig.redirects!()
    expect(r).toEqual(
      expect.arrayContaining([
        { source: '/conectar', destination: '/conexoes/assistente', permanent: false },
        { source: '/conectar/redes', destination: '/conexoes', permanent: false },
      ]),
    )
    expect(r.some((x) => x.source.startsWith('/conectar/redes/retorno'))).toBe(false)
  })

  it('links antigos da Biblioteca e de Conexões → Inspiração vão para a Base (a query segue)', async () => {
    const r = await nextConfig.redirects!()
    expect(r).toContainEqual({ source: '/conexoes/inspiracao', destination: '/base?aba=perfis', permanent: false })
    const lib = r.find((x) => x.source === '/biblioteca')!
    expect(lib).toMatchObject({ destination: '/base', permanent: false })
    const value = new RegExp(`^${(lib.has![0] as { value: string }).value}$`)
    for (const aba of ['pesquisa', 'inspiracao', 'rivais', 'referencias', 'reddit']) expect(value.test(aba)).toBe(true)
    expect(value.test('meus')).toBe(false)
  })
})
