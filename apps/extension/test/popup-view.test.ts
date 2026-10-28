import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Msg } from '../src/lib/messages'
import { mountPopup, type PageApi, type PageInfo } from '../src/popup/view'

const signedIn = { signedIn: true, email: 'dev@teste.dev', companyId: 'c1', companyName: 'Estúdio', companies: [] }
const igPage: PageInfo = {
  platform: 'instagram',
  handle: 'scofieldmastering',
  name: 'Scofield',
  avatar: null,
  following: { available: true, count: 3 },
}
const user = (handle: string) => ({ handle, name: handle.toUpperCase(), avatar: null, verified: false })

function setup(opts: { page?: PageInfo | null; status?: unknown; existing?: string[]; add?: (input: string) => unknown } = {}) {
  const sent: Msg[] = []
  const send = vi.fn(async (m: Msg) => {
    sent.push(m)
    if (m.type === 'status') return opts.status ?? signedIn
    if (m.type === 'existing') return { handles: opts.existing ?? [] }
    if (m.type === 'add') return opts.add ? opts.add(m.input) : { ok: true, already: false }
    return { ok: true }
  })
  const page: PageApi = {
    info: vi.fn(async () => (opts.page === undefined ? igPage : opts.page)),
    following: vi.fn(async (maxId: string | null) =>
      maxId ? { users: [user('quarto')], nextMaxId: null } : { users: [user('luana'), user('lf_suzuki'), user('thais')], nextMaxId: 'p2' },
    ),
  }
  const openApp = vi.fn()
  return { send, sent, page, openApp }
}

let app: HTMLElement
beforeEach(() => {
  document.body.innerHTML = '<main id="app"></main>'
  app = document.getElementById('app')!
})
const text = () => app.textContent ?? ''
const btn = (name: string) => [...app.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!
const box = (h: string) => app.querySelector<HTMLInputElement>(`input[data-handle="${h}"]`)!
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('popup', () => {
  it('mostra o perfil da página e quem ele segue', async () => {
    const d = setup()
    await mountPopup(app, d)
    expect(text()).toContain('Perfil da página')
    expect(text()).toContain('scofieldmastering')
    expect(text()).toContain('Perfis que ele segue')
    expect([...app.querySelectorAll('input[data-handle]')].map((i) => (i as HTMLInputElement).dataset.handle)).toEqual([
      'luana',
      'lf_suzuki',
      'thais',
    ])
  })

  it('Adicionar o perfil da página manda a URL canônica com o nome', async () => {
    const d = setup()
    await mountPopup(app, d)
    btn('Adicionar').click()
    await flush()
    expect(d.sent.find((m) => m.type === 'add')).toEqual({
      type: 'add',
      input: 'https://www.instagram.com/scofieldmastering/',
      displayName: 'Scofield',
    })
    expect(text()).toContain('Adicionado')
  })

  it('quem já é inspiração vem marcado e travado (página e lista)', async () => {
    const d = setup({ existing: ['scofieldmastering', 'lf_suzuki'] })
    await mountPopup(app, d)
    expect(text()).toContain('Já é inspiração')
    expect(box('lf_suzuki').checked).toBe(true)
    expect(box('lf_suzuki').disabled).toBe(true)
  })

  it('seleciona e importa um por vez, com progresso e o resultado', async () => {
    const order: string[] = []
    const d = setup({
      add: (input) => {
        order.push(input)
        return input.includes('thais') ? { ok: false, error: 'invalid_handle' } : { ok: true, already: false }
      },
    })
    await mountPopup(app, d)
    expect(btn('Importar').disabled).toBe(true)
    box('luana').click()
    box('thais').click()
    expect(btn('Importar 2 perfis')).toBeTruthy()
    btn('Importar 2 perfis').click()
    await flush()
    expect(order).toEqual(['https://www.instagram.com/luana/', 'https://www.instagram.com/thais/'])
    expect(text()).toContain('1 importado, 1 falhou')
    expect(box('luana').disabled).toBe(true)
    expect(box('thais').disabled).toBe(false)
  })

  it('Selecionar todos marca só quem ainda não é inspiração', async () => {
    const d = setup({ existing: ['lf_suzuki'] })
    await mountPopup(app, d)
    btn('Selecionar todos').click()
    expect(btn('Importar 2 perfis')).toBeTruthy()
  })

  it('Carregar mais busca a próxima página e some no fim', async () => {
    const d = setup()
    await mountPopup(app, d)
    btn('Carregar mais').click()
    await flush()
    expect(d.page.following).toHaveBeenLastCalledWith('p2')
    expect(box('quarto')).toBeTruthy()
    expect(btn('Carregar mais')).toBeUndefined()
  })

  it('perfil privado → avisa e não lista', async () => {
    const d = setup({ page: { ...igPage, following: { available: false, reason: 'private' } } })
    await mountPopup(app, d)
    expect(text()).toContain('Esse perfil é privado')
    expect(d.page.following).not.toHaveBeenCalled()
  })

  it('LinkedIn → só o perfil da página', async () => {
    const d = setup({
      page: { platform: 'linkedin', handle: 'joao', name: 'João', avatar: null, following: { available: false, reason: 'unsupported' } },
    })
    await mountPopup(app, d)
    expect(text()).toContain('Perfil da página')
    expect(text()).not.toContain('Perfis que ele segue')
  })

  it('fora de um perfil → explica onde usar', async () => {
    const d = setup({ page: null })
    await mountPopup(app, d)
    expect(text()).toContain('Abra um perfil no Instagram ou no LinkedIn')
  })

  it('sem sessão → só "Entrar no autor.ai"', async () => {
    const d = setup({ status: { signedIn: false } })
    await mountPopup(app, d)
    btn('Entrar no autor.ai').click()
    await flush()
    expect(d.sent.at(-1)).toEqual({ type: 'login' })
    expect(d.page.info).not.toHaveBeenCalled()
  })
})
