import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type SetAll = (
  cookies: { name: string; value: string; options: Record<string, unknown> }[],
  headers: Record<string, string>,
) => void

/** Supabase falso: `claims` decide se há sessão; `refresh` simula a renovação (cookies + cache headers). */
const ssr = vi.hoisted(() => ({ signedIn: false, refresh: false }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, opts: { cookies: { setAll: SetAll } }) => ({
    auth: {
      getClaims: async () => {
        if (ssr.refresh) {
          opts.cookies.setAll([{ name: 'sb-token', value: 'novo', options: { path: '/' } }], {
            'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
            Expires: '0',
            Pragma: 'no-cache',
          })
        }
        return { data: ssr.signedIn ? { claims: { sub: 'u-1' } } : null }
      },
    },
  }),
}))

import { config, proxy } from '../../src/proxy'

const req = (path: string) => new NextRequest(new URL(path, 'http://localhost:3000'))

beforeEach(() => {
  ssr.signedIn = false
  ssr.refresh = false
})

describe('proxy', () => {
  // F — a volta é /conexoes/retorno; a antiga segue valendo um ciclo.
  for (const path of ['/conexoes/retorno', '/conectar/redes/retorno']) {
    it(`sem sessão em ${path}: o next não leva code nem state (volta para /conexoes)`, async () => {
      const res = await proxy(req(`${path}?rede=instagram&code=SEGREDO&state=st`))
      const to = new URL(res.headers.get('location')!)
      expect(to.pathname).toBe('/login')
      expect(to.searchParams.get('next')).toBe('/conexoes')
      expect(res.headers.get('location')).not.toContain('SEGREDO')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    })

    it(`com sessão em ${path}: Referrer-Policy no-referrer`, async () => {
      ssr.signedIn = true
      const res = await proxy(req(`${path}?rede=instagram&code=c&state=s`))
      expect(res.headers.get('location')).toBeNull()
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    })
  }

  it('sem sessão em rota do app → /login?next=', async () => {
    const res = await proxy(req('/pipeline?card=1'))
    expect(res.status).toBe(307)
    const to = new URL(res.headers.get('location')!)
    expect(to.pathname).toBe('/login')
    expect(to.searchParams.get('next')).toBe('/pipeline?card=1')
  })

  it('sem sessão no / (landing) passa; o resto do app segue fechado', async () => {
    const res = await proxy(req('/'))
    expect(res.headers.get('location')).toBeNull()
    expect(res.status).toBe(200)
    const dash = await proxy(req('/dashboard'))
    expect(new URL(dash.headers.get('location')!).pathname).toBe('/login')
  })

  it('com sessão no / também passa (a landing mostra "Abrir o app")', async () => {
    ssr.signedIn = true
    const res = await proxy(req('/'))
    expect(res.headers.get('location')).toBeNull()
  })

  it('sem sessão em /oauth/consentimento passa (a página manda ao login preservando a query)', async () => {
    const res = await proxy(req('/oauth/consentimento?authorization_id=abc'))
    expect(res.headers.get('location')).toBeNull()
    expect(res.status).toBe(200)
  })

  it('com sessão em /login respeita o ?next= seguro', async () => {
    ssr.signedIn = true
    const res = await proxy(req('/login?next=%2Fbiblioteca%3Fkind%3Drival'))
    expect(new URL(res.headers.get('location')!).pathname + new URL(res.headers.get('location')!).search).toBe(
      '/biblioteca?kind=rival',
    )
  })

  it('com sessão em /cadastro com ?next= de fora (ou de auth) vai para /dashboard', async () => {
    ssr.signedIn = true
    for (const next of ['https://evil.example', '//evil.example', '/login']) {
      const res = await proxy(req(`/cadastro?next=${encodeURIComponent(next)}`))
      expect(res.headers.get('location')).toBe('http://localhost:3000/dashboard')
    }
    const plain = await proxy(req('/login'))
    expect(plain.headers.get('location')).toBe('http://localhost:3000/dashboard')
  })

  it('sessão renovada: cookies e cache-control vão na resposta e no redirect', async () => {
    ssr.signedIn = true
    ssr.refresh = true
    const next = await proxy(req('/pipeline'))
    expect(next.cookies.get('sb-token')?.value).toBe('novo')
    expect(next.headers.get('cache-control')).toMatch(/no-store/)
    expect(next.headers.get('pragma')).toBe('no-cache')

    const redirect = await proxy(req('/login'))
    expect(redirect.status).toBe(307)
    expect(redirect.cookies.get('sb-token')?.value).toBe('novo')
    expect(redirect.headers.get('cache-control')).toMatch(/no-store/)
    expect(redirect.headers.get('expires')).toBe('0')
  })
})

describe('matcher do proxy', () => {
  const matches = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path))
  it('não passa pelos arquivos da prévia do carrossel (/render/*, H)', () => {
    expect(matches('/render/hb.wasm')).toBe(false)
    expect(matches('/render/fonts/inter-400.ttf')).toBe(false)
    expect(matches('/carrosseis/k-1')).toBe(true)
  })

  it('não passa pelo manifest e pelos ícones do PWA (o navegador busca sem sessão)', () => {
    expect(matches('/manifest.webmanifest')).toBe(false)
    expect(matches('/icon')).toBe(false)
    expect(matches('/apple-icon')).toBe(false)
    expect(matches('/icons/maskable-512.png')).toBe(false)
    expect(matches('/conexoes')).toBe(true)
    // Só as rotas exatas: uma tela futura que comece com "icon" continua protegida.
    expect(matches('/iconografia')).toBe(true)
  })
})
