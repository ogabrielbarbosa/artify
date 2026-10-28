import { readFollowing, scrollContainer, type FollowingRow } from '../lib/following'
import type { AddResult, Existing, Status } from '../lib/messages'
import type { Send } from './profile-button'
import { WEB_URL } from '../config'
import { logoSvg } from './logo'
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

  // Faixa do autor.ai no rodapé do modal (estilos em PAGE_CSS, pelos atributos `data-autor-*`).
  const bar = document.createElement('div')
  bar.dataset.autorBar = ''
  const progress = document.createElement('div')
  progress.className = 'autor-progress'
  const logo = document.createElement('span')
  logo.className = 'autor-logo'
  logo.innerHTML = logoSvg(28)
  const text = document.createElement('div')
  text.className = 'autor-text'
  const title = document.createElement('span')
  title.className = 'autor-title'
  const sub = document.createElement('span')
  sub.className = 'autor-sub'
  text.append(title, sub)
  const button = document.createElement('button')
  button.type = 'button'
  bar.append(progress, logo, text, button)
  // Logo abaixo da lista que rola: fica dentro da caixa visível do modal.
  ;(scrollContainer(dialog)?.parentElement ?? dialog).append(bar)

  const appLink = () => {
    const a = document.createElement('a')
    a.href = `${WEB_URL}/conexoes/inspiracao`
    a.target = '_blank'
    a.rel = 'noreferrer'
    a.textContent = 'Ver no app'
    return a
  }

  /** `note` substitui a contagem (progresso ou resultado do lote); `done` mostra o link para o app. */
  function render(note?: { title: string; sub: string; done?: boolean; pct?: number }) {
    progress.style.width = `${note?.pct ?? 0}%`
    if (!status.signedIn) {
      title.textContent = 'Adicionar à inspiração'
      sub.textContent = 'Entre para escolher perfis desta lista'
      button.textContent = 'Entrar no autor.ai'
      button.disabled = false
      return
    }
    title.textContent = note?.title ?? plural(selected.size, 'selecionado', 'selecionados')
    sub.replaceChildren(note?.sub ?? 'Marque quem você quer acompanhar')
    if (note?.done) sub.append(' · ', appLink())
    button.textContent = 'Adicionar'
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
    box.className = 'autor-check'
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
      render({ title: `${i + 1} de ${queue.length}`, sub: 'Adicionando à inspiração…', pct: ((i + 0.5) / queue.length) * 100 })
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
    render({
      title: failed ? `${done}, ${plural(failed, 'falhou', 'falharam')}` : done,
      sub: failed ? 'Passe o mouse na caixa para ver o motivo' : 'Coleta e análise começam em instantes',
      done: ok > 0,
      pct: 0,
    })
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
