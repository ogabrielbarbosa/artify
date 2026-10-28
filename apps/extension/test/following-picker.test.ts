import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Msg } from '../src/lib/messages'
import { mountFollowingPicker } from '../src/ui/following-picker'

const html = readFileSync(resolve(import.meta.dirname, 'fixtures/ig-following.html'), 'utf8')
const signedIn = { signedIn: true, email: 'dev@teste.dev', companyId: 'c', companyName: 'Estúdio', companies: [] }

function fakeSend(add: (input: string) => unknown = () => ({ ok: true, already: false }), existing: string[] = []) {
  const sent: Msg[] = []
  const send = vi.fn(async (m: Msg) => {
    sent.push(m)
    if (m.type === 'status') return signedIn
    if (m.type === 'existing') return { handles: existing }
    if (m.type === 'add') return add(m.input)
    return { ok: true }
  })
  return { send, sent }
}

const dialog = () => document.querySelector('[role="dialog"]')!
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[data-autor-handle]')]
const box = (h: string) => document.querySelector<HTMLInputElement>(`input[data-autor-handle="${h}"]`)!
const action = () => document.querySelector<HTMLButtonElement>('[data-autor-bar] button')!
const bar = () => document.querySelector<HTMLElement>('[data-autor-bar]')!
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  document.body.innerHTML = html
})

describe('seleção no modal Seguindo', () => {
  it('uma caixa por perfil; quem já é inspiração vem marcado e desabilitado', async () => {
    await mountFollowingPicker(dialog(), 'dono', fakeSend(undefined, ['joao_ai']).send)
    expect(boxes().map((b) => b.dataset.autorHandle)).toEqual(['maria.dev', 'joao_ai', 'ana.codes'])
    expect(boxes().every((b) => b.classList.contains('autor-check'))).toBe(true)
    expect(box('joao_ai').checked).toBe(true)
    expect(box('joao_ai').disabled).toBe(true)
    expect(action().disabled).toBe(true)
  })

  it('marcar mostra a contagem; adicionar manda um por vez e mostra o progresso', async () => {
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const { send } = fakeSend(async (input: string) => {
      order.push(input)
      if (order.length === 1) await gate
      return { ok: true, already: false }
    })
    await mountFollowingPicker(dialog(), 'dono', send)
    box('maria.dev').click()
    box('ana.codes').click()
    expect(bar().textContent).toContain('2 selecionados')
    expect(action().textContent).toBe('Adicionar')
    action().click()
    await flush()
    expect(bar().textContent).toContain('1 de 2')
    expect(order).toEqual(['https://www.instagram.com/maria.dev/'])
    release()
    await flush()
    await flush()
    expect(order).toEqual(['https://www.instagram.com/maria.dev/', 'https://www.instagram.com/ana.codes/'])
    expect(bar().textContent).toContain('2 adicionados')
    expect(box('maria.dev').disabled).toBe(true)
    const link = bar().querySelector<HTMLAnchorElement>('a')!
    expect(link.textContent).toBe('Ver no app')
    expect(link.href).toMatch(/\/conexoes\/inspiracao$/)
  })

  it('uma falha → "1 adicionado, 1 falhou" e o motivo no título da caixa', async () => {
    const { send } = fakeSend((input) =>
      input.includes('ana') ? { ok: false, error: 'invalid_handle' } : { ok: true, already: false },
    )
    await mountFollowingPicker(dialog(), 'dono', send)
    box('maria.dev').click()
    box('ana.codes').click()
    action().click()
    await flush()
    await flush()
    expect(bar().textContent).toContain('1 adicionado, 1 falhou')
    expect(box('ana.codes').title).not.toBe('')
    expect(box('ana.codes').disabled).toBe(false)
  })

  it('o nome da linha vai como displayName', async () => {
    const { send, sent } = fakeSend()
    await mountFollowingPicker(dialog(), 'dono', send)
    box('maria.dev').click()
    action().click()
    await flush()
    expect(sent.find((m) => m.type === 'add')).toEqual({
      type: 'add',
      input: 'https://www.instagram.com/maria.dev/',
      displayName: 'Maria Dev',
    })
  })

  it('linhas novas ao rolar ganham caixa no refresh, sem duplicar as antigas', async () => {
    const picker = await mountFollowingPicker(dialog(), 'dono', fakeSend().send)
    const list = dialog().querySelector('.scroll > div')!
    list.insertAdjacentHTML(
      'beforeend',
      '<div class="row"><a href="/novo.perfil/"><img src="x.jpg"></a><div><a href="/novo.perfil/"><span>novo.perfil</span></a><span>Novo</span></div></div>',
    )
    picker.refresh()
    expect(boxes().map((b) => b.dataset.autorHandle)).toEqual(['maria.dev', 'joao_ai', 'ana.codes', 'novo.perfil'])
  })

  it('clicar na caixa não navega (o clique não sobe para o link da linha)', async () => {
    await mountFollowingPicker(dialog(), 'dono', fakeSend().send)
    const onRow = vi.fn()
    box('maria.dev').closest('.row')!.addEventListener('click', onRow)
    box('maria.dev').click()
    expect(onRow).not.toHaveBeenCalled()
  })

  it('recheck relê a sessão: sem sessão a barra pede login; depois de entrar, mostra a contagem', async () => {
    let status: unknown = { signedIn: false }
    const send = vi.fn(async (m: Msg) => {
      if (m.type === 'status') return status
      if (m.type === 'existing') return { handles: ['joao_ai'] }
      return { ok: true }
    })
    const picker = await mountFollowingPicker(dialog(), 'dono', send)
    expect(action().textContent).toBe('Entrar no autor.ai')
    status = signedIn
    await picker.recheck()
    expect(action().textContent).toBe('Adicionar')
    expect(action().disabled).toBe(true)
    expect(box('joao_ai').disabled).toBe(true)
  })

  it('destroy tira a barra e as caixas', async () => {
    const picker = await mountFollowingPicker(dialog(), 'dono', fakeSend().send)
    picker.destroy()
    expect(document.querySelector('[data-autor-bar]')).toBeNull()
    expect(boxes()).toHaveLength(0)
  })
})
