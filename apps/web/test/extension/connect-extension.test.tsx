import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ calls: [] as string[], fail: null as null | { status: number; code: string } }))
vi.mock('../../src/lib/api', async (orig) => {
  const mod = await orig<typeof import('../../src/lib/api')>()
  return {
    ...mod,
    apiFetch: vi.fn(async (path: string) => {
      api.calls.push(path)
      if (api.fail) throw new mod.ApiError(api.fail.status, api.fail.code)
      return { tokenHash: 'hash-1', email: 'dev@teste.dev', companyId: 'co-1' }
    }),
  }
})
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ email: 'dev@teste.dev' }) }))

const { ConnectExtension } = await import('../../src/components/extension/ConnectExtension')
const { extensionIdFrom } = await import('../../src/lib/extension')

const ID = 'abcdefghijklmnopabcdefghijklmnop'
type Chrome = { runtime?: { sendMessage: (id: any, msg: any, cb: (r: unknown) => void) => void; lastError?: { message: string } } }
const g = globalThis as unknown as { chrome?: Chrome }

beforeEach(() => {
  api.calls = []
  api.fail = null
})
afterEach(() => {
  delete g.chrome
  vi.unstubAllEnvs()
})

describe('extensionIdFrom', () => {
  it('só aceita ?ext= da lista NEXT_PUBLIC_EXTENSION_ID: id de outra extensão não recebe a sessão', () => {
    vi.stubEnv('NEXT_PUBLIC_EXTENSION_ID', `${ID},pppppppppppppppppppppppppppppppp`)
    expect(extensionIdFrom('pppppppppppppppppppppppppppppppp')).toBe('pppppppppppppppppppppppppppppppp')
    expect(extensionIdFrom('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(ID)
    vi.stubEnv('NEXT_PUBLIC_EXTENSION_ID', '')
    expect(extensionIdFrom('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBeNull()
  })

  it('inválido ou vazio cai no primeiro NEXT_PUBLIC_EXTENSION_ID; sem ele, null', () => {
    vi.stubEnv('NEXT_PUBLIC_EXTENSION_ID', '')
    expect(extensionIdFrom(ID)).toBeNull()
    expect(extensionIdFrom('xyz')).toBeNull()
    expect(extensionIdFrom(null)).toBeNull()
    vi.stubEnv('NEXT_PUBLIC_EXTENSION_ID', 'pppppppppppppppppppppppppppppppp')
    expect(extensionIdFrom('nao-e-id')).toBe('pppppppppppppppppppppppppppppppp')
  })
})

describe('ConnectExtension', () => {
  it('pede o link à api e entrega tokenHash e company à extensão', async () => {
    const sent: unknown[] = []
    g.chrome = {
      runtime: {
        sendMessage: (id: unknown, msg: unknown, cb: (r: unknown) => void) => {
          sent.push([id, msg])
          cb({ ok: true })
        },
      },
    }
    render(<ConnectExtension extensionId={ID} />)
    expect(screen.getByText(/dev@teste\.dev/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Conectar a extensão' }))
    expect(await screen.findByText('Extensão conectada. Pode fechar esta aba.')).toBeTruthy()
    expect(api.calls).toEqual(['/v1/extension/link'])
    expect(sent).toEqual([[ID, { type: 'autor:connect', tokenHash: 'hash-1', companyId: 'co-1' }]])
  })

  it('sem a extensão instalada → erro com o link da loja', async () => {
    vi.stubEnv('NEXT_PUBLIC_EXTENSION_STORE_URL', 'https://chromewebstore.google.com/detail/x')
    render(<ConnectExtension extensionId={ID} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar a extensão' }))
    expect(await screen.findByText(/não encontramos a extensão/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: /instalar a extensão/i }).getAttribute('href')).toBe(
      'https://chromewebstore.google.com/detail/x',
    )
  })

  it('a extensão recusa (lastError) → também "não encontramos"', async () => {
    g.chrome = {
      runtime: {
        sendMessage(_id: unknown, _msg: unknown, cb: (r: unknown) => void) {
          g.chrome!.runtime!.lastError = { message: 'Could not establish connection' }
          cb(undefined)
          delete g.chrome!.runtime!.lastError
        },
      },
    }
    render(<ConnectExtension extensionId={ID} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar a extensão' }))
    expect(await screen.findByText(/não encontramos a extensão/i)).toBeTruthy()
  })

  it('api 503 → a conexão não está configurada no servidor', async () => {
    api.fail = { status: 503, code: 'not_configured' }
    render(<ConnectExtension extensionId={ID} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar a extensão' }))
    expect(await screen.findByText('A conexão da extensão não está configurada no servidor.')).toBeTruthy()
  })

  it('sem id de extensão → explica e não mostra o botão', () => {
    render(<ConnectExtension extensionId={null} />)
    expect(screen.queryByRole('button', { name: 'Conectar a extensão' })).toBeNull()
    expect(screen.getByText(/abra esta página pela extensão/i)).toBeTruthy()
  })
})
