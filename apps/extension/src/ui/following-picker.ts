import { readFollowing, scrollContainer, type FollowingRow } from '../lib/following'
import type { AddResult, Existing, Status } from '../lib/messages'
import type { Send } from './profile-button'
import { BAR_BUTTON_STYLE, BAR_STYLE, CHECKBOX_STYLE } from './styles'
import { errorText, plural, profileUrl } from './text'

/**
 * Caixas de seleção nas linhas do modal Seguindo e a barra "N selecionados · Adicionar". Adiciona um perfil
 * por vez (cada um é coletado e analisado, como pela tela de Inspiração).
 */
export async function mountFollowingPicker(dialog: Element, owner: string, send: Send) {
  let status = (await send({ type: 'status' })) as Status
  const existing = new Set<string>()
  const loadExisting = async () => {
    existing.clear()
    if (!status.signedIn) return
    for (const h of ((await send({ type: 'existing', platform: 'instagram' })) as Existing).handles) existing.add(h)
  }
  await loadExisting()
  const rows = new Map<string, FollowingRow>()
  const selected = new Set<string>()
  let busy = false

  const bar = document.createElement('div')
  bar.dataset.autorBar = ''
  bar.setAttribute('style', BAR_STYLE)
  const label = document.createElement('span')
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('style', BAR_BUTTON_STYLE)
  bar.append(label, button)
  // Logo abaixo da lista que rola: fica dentro da caixa visível do modal.
  ;(scrollContainer(dialog)?.parentElement ?? dialog).append(bar)

  function render(note = '') {
    label.textContent = note
    if (!status.signedIn) {
      button.textContent = 'Entrar no autor.ai'
      button.disabled = false
      return
    }
    button.textContent = `${plural(selected.size, 'selecionado', 'selecionados')} · Adicionar`
    button.disabled = busy || selected.size === 0
  }

  function markExisting(box: HTMLInputElement, handle: string) {
    if (!existing.has(handle)) return
    box.checked = true
    box.disabled = true
    box.title = 'Já é inspiração'
  }

  function inject(row: FollowingRow) {
    const old = row.el.querySelector<HTMLInputElement>('input[data-autor-handle]')
    if (old) return markExisting(old, row.handle)
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.dataset.autorHandle = row.handle
    box.setAttribute('style', CHECKBOX_STYLE)
    box.setAttribute('aria-label', `Adicionar ${row.handle} à inspiração`)
    markExisting(box, row.handle)
    // A linha inteira é link para o perfil: o clique na caixa não pode subir.
    box.addEventListener('click', (e) => {
      e.stopPropagation()
      if (box.checked) selected.add(row.handle)
      else selected.delete(row.handle)
      render()
    })
    if (getComputedStyle(row.el).display !== 'flex') row.el.style.display = 'flex'
    row.el.style.alignItems = 'center'
    row.el.prepend(box)
  }

  function refresh() {
    for (const row of readFollowing(dialog, owner)) {
      if (!rows.has(row.handle)) rows.set(row.handle, row)
      inject(row)
    }
  }

  async function addSelected() {
    busy = true
    const queue = [...selected]
    let ok = 0
    let failed = 0
    for (const [i, handle] of queue.entries()) {
      render(`${i + 1} de ${queue.length}`)
      const row = rows.get(handle)
      const box = row?.el.querySelector<HTMLInputElement>('input[data-autor-handle]')
      const res = (await send({
        type: 'add',
        input: profileUrl('instagram', handle),
        displayName: row?.name ?? null,
      })) as AddResult
      if (res.ok) {
        ok++
        existing.add(handle)
        selected.delete(handle)
        if (box) {
          box.disabled = true
          box.title = 'Já é inspiração'
        }
      } else {
        failed++
        if (box) box.title = errorText(res.error)
      }
    }
    busy = false
    const done = plural(ok, 'adicionado', 'adicionados')
    render(failed ? `${done}, ${plural(failed, 'falhou', 'falharam')}` : done)
  }

  button.addEventListener('click', () => {
    if (!status.signedIn) return void send({ type: 'login' })
    if (!busy && selected.size) void addSelected()
  })

  /** A pessoa entrou ou saiu em outra aba: relê a sessão e quem já é inspiração. */
  async function recheck() {
    status = (await send({ type: 'status' })) as Status
    await loadExisting()
    refresh()
    render()
  }

  function destroy() {
    bar.remove()
    for (const box of dialog.querySelectorAll('input[data-autor-handle]')) box.remove()
  }

  refresh()
  render()
  return { refresh, recheck, destroy }
}
