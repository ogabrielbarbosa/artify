import { describe, expect, it, vi } from 'vitest'
import { createInternalHandler, handleExternal, type HandlerDeps } from '../src/background/handlers'

function deps(over: Partial<HandlerDeps> = {}): HandlerDeps & { clock: { t: number } } {
  const clock = { t: 0 }
  return {
    clock,
    allowedWebOrigins: ['http://localhost:3100'],
    connect: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    setCompany: vi.fn(async () => {}),
    openLogin: vi.fn(async () => {}),
    listRivals: vi.fn(async () => ['maria']),
    api: {
      addInspiration: vi.fn(async () => ({ ok: true as const, already: false })),
      me: vi.fn(async () => ({ email: 'dev@teste.dev', companyId: 'co-1', companyName: 'Estúdio', companies: [] })),
    },
    now: () => clock.t,
    ...over,
  }
}

describe('handleExternal', () => {
  it('origem fora da lista → forbidden, sem conectar', async () => {
    const d = deps()
    const res = await handleExternal({ type: 'autor:connect', tokenHash: 'h', companyId: 'c' }, 'https://evil.example', d)
    expect(res).toEqual({ ok: false, error: 'forbidden' })
    expect(d.connect).not.toHaveBeenCalled()
  })

  it('origem do web → conecta com o tokenHash e a company', async () => {
    const d = deps()
    const res = await handleExternal({ type: 'autor:connect', tokenHash: 'h', companyId: 'c' }, 'http://localhost:3100', d)
    expect(res).toEqual({ ok: true })
    expect(d.connect).toHaveBeenCalledWith('h', 'c')
  })

  it('mensagem malformada → invalid', async () => {
    const d = deps()
    expect(await handleExternal({ type: 'autor:connect' }, 'http://localhost:3100', d)).toEqual({ ok: false, error: 'invalid' })
    expect(d.connect).not.toHaveBeenCalled()
  })

  it('verifyOtp falhou → connect_failed', async () => {
    const d = deps({ connect: vi.fn(async () => Promise.reject(new Error('expirado'))) })
    expect(
      await handleExternal({ type: 'autor:connect', tokenHash: 'h', companyId: 'c' }, 'http://localhost:3100', d),
    ).toEqual({ ok: false, error: 'connect_failed' })
  })
})

describe('createInternalHandler', () => {
  it('existing usa o cache por 60 s e recarrega depois', async () => {
    const d = deps()
    const handle = createInternalHandler(d)
    expect(await handle({ type: 'existing', platform: 'instagram' })).toEqual({ handles: ['maria'] })
    d.clock.t = 59_000
    await handle({ type: 'existing', platform: 'instagram' })
    expect(d.listRivals).toHaveBeenCalledTimes(1)
    d.clock.t = 61_000
    await handle({ type: 'existing', platform: 'instagram' })
    expect(d.listRivals).toHaveBeenCalledTimes(2)
  })

  it('add que deu certo invalida o cache', async () => {
    const d = deps()
    const handle = createInternalHandler(d)
    await handle({ type: 'existing', platform: 'instagram' })
    expect(await handle({ type: 'add', input: 'joao', displayName: null })).toEqual({ ok: true, already: false })
    await handle({ type: 'existing', platform: 'instagram' })
    expect(d.listRivals).toHaveBeenCalledTimes(2)
  })

  it('existing sem sessão (listRivals lança) → lista vazia', async () => {
    const d = deps({ listRivals: vi.fn(async () => Promise.reject(new Error('sem sessão'))) })
    expect(await createInternalHandler(d)({ type: 'existing', platform: 'linkedin' })).toEqual({ handles: [] })
  })

  it('status: com sessão traz e-mail e company; sem, signedIn false', async () => {
    const d = deps()
    expect(await createInternalHandler(d)({ type: 'status' })).toEqual({
      signedIn: true,
      email: 'dev@teste.dev',
      companyId: 'co-1',
      companyName: 'Estúdio',
      companies: [],
    })
    const off = deps({ api: { ...deps().api, me: vi.fn(async () => null) } })
    expect(await createInternalHandler(off)({ type: 'status' })).toEqual({ signedIn: false })
  })

  it('login, signOut e setCompany delegam; trocar de company limpa o cache', async () => {
    const d = deps()
    const handle = createInternalHandler(d)
    await handle({ type: 'existing', platform: 'instagram' })
    await handle({ type: 'login' })
    await handle({ type: 'setCompany', companyId: 'co-2' })
    await handle({ type: 'signOut' })
    expect(d.openLogin).toHaveBeenCalled()
    expect(d.setCompany).toHaveBeenCalledWith('co-2')
    expect(d.signOut).toHaveBeenCalled()
    await handle({ type: 'existing', platform: 'instagram' })
    expect(d.listRivals).toHaveBeenCalledTimes(2)
  })
})
