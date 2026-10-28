import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Msg } from '../src/lib/messages'
import { mountProfileButton } from '../src/ui/profile-button'

const signedIn = { signedIn: true, email: 'dev@teste.dev', companyId: 'c', companyName: 'Estúdio', companies: [] }
const profile = { platform: 'instagram' as const, handle: 'maria', displayName: 'Maria' }

function fakeSend(over: Partial<Record<Msg['type'], unknown>> = {}) {
  const sent: Msg[] = []
  const send = vi.fn(async (m: Msg) => {
    sent.push(m)
    if (m.type in over) return over[m.type]
    if (m.type === 'status') return signedIn
    if (m.type === 'existing') return { handles: [] }
    if (m.type === 'add') return { ok: true, already: false }
    return { ok: true }
  })
  return { send, sent }
}

let host: HTMLElement
beforeEach(() => {
  document.body.innerHTML = ''
  host = document.createElement('div')
  document.body.append(host)
})
const button = () => host.querySelector('button')!
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('botão do perfil', () => {
  it('perfil novo → "Adicionar à inspiração"; clique adiciona pela URL canônica com o nome', async () => {
    const { send, sent } = fakeSend()
    await mountProfileButton(host, send, profile)
    expect(button().textContent).toBe('Adicionar à inspiração')
    button().click()
    expect(button().textContent).toBe('Adicionando…')
    await flush()
    expect(button().textContent).toBe('Adicionado')
    const link = host.querySelector<HTMLAnchorElement>('a')!
    expect(link.textContent).toBe('Ver no app')
    expect(link.href).toMatch(/\/conexoes\/inspiracao$/)
    expect(sent.at(-1)).toEqual({ type: 'add', input: 'https://www.instagram.com/maria/', displayName: 'Maria' })
  })

  it('já está na lista → "Já é inspiração" desabilitado', async () => {
    const { send } = fakeSend({ existing: { handles: ['maria'] } })
    await mountProfileButton(host, send, profile)
    expect(button().textContent).toBe('Já é inspiração')
    expect(button().disabled).toBe(true)
  })

  it('a api diz que já existia → "Já é inspiração"', async () => {
    const { send } = fakeSend({ add: { ok: true, already: true } })
    await mountProfileButton(host, send, profile)
    button().click()
    await flush()
    expect(button().textContent).toBe('Já é inspiração')
  })

  it('sem sessão → "Entrar no autor.ai" e o clique pede o login', async () => {
    const { send, sent } = fakeSend({ status: { signedIn: false } })
    await mountProfileButton(host, send, profile)
    expect(button().textContent).toBe('Entrar no autor.ai')
    button().click()
    await flush()
    expect(sent.at(-1)).toEqual({ type: 'login' })
  })

  it('LinkedIn usa a URL /in/', async () => {
    const { send, sent } = fakeSend()
    await mountProfileButton(host, send, { platform: 'linkedin', handle: 'joao-1', displayName: null })
    button().click()
    await flush()
    expect(sent.at(-1)).toEqual({ type: 'add', input: 'https://www.linkedin.com/in/joao-1/', displayName: null })
  })

  it('offline → mensagem e o botão volta a deixar tentar', async () => {
    const { send } = fakeSend({ add: { ok: false, error: 'offline' } })
    await mountProfileButton(host, send, profile)
    button().click()
    await flush()
    expect(host.textContent).toContain('Sem conexão com o autor.ai, tente de novo')
    expect(button().textContent).toBe('Adicionar à inspiração')
    expect(button().disabled).toBe(false)
  })

  it('refresh relê a sessão: depois de entrar em outra aba, o botão vira "Adicionar à inspiração"', async () => {
    let status: unknown = { signedIn: false }
    const { send } = fakeSend()
    send.mockImplementation(async (m: Msg) => {
      if (m.type === 'status') return status
      if (m.type === 'existing') return { handles: [] }
      return { ok: true }
    })
    const ui = await mountProfileButton(host, send, profile)
    expect(button().textContent).toBe('Entrar no autor.ai')
    status = signedIn
    await ui.refresh()
    expect(button().textContent).toBe('Adicionar à inspiração')
    expect(host.querySelectorAll('button')).toHaveLength(1)
  })
})
