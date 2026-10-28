import type { AddResult, Existing, FollowingResult, FollowUser, Msg, PageInfo, Status } from '../lib/messages'
import { logoSvg } from '../ui/logo'
import { errorText, plural, profileUrl } from '../ui/text'

export type { PageInfo }

/** O content script da aba ativa: o perfil aberto e a lista de quem ele segue. `info` lança sem content script. */
export type PageApi = {
  info: () => Promise<PageInfo | null>
  following: (maxId: string | null) => Promise<FollowingResult>
}

export type PopupDeps = {
  send: (m: Msg) => Promise<unknown>
  page: PageApi
  openApp: () => void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

function button(text: string, kind: 'primary' | 'ghost' | 'small' | 'small primary', onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className: `btn ${kind}`, textContent: text })
  b.onclick = onClick
  return b
}

/** Foto da rede; sem foto (ou o CDN recusou), a inicial. */
function avatar(url: string | null, handle: string, size: 'md' | 'sm' = 'sm'): HTMLElement {
  const fallback = el('span', { className: `avatar ${size}`, textContent: handle.charAt(0) })
  if (!url) return fallback
  const img = el('img', { className: `avatar ${size}`, src: url, alt: '', referrerPolicy: 'no-referrer' })
  img.onerror = () => img.replaceWith(fallback)
  return img
}

function header(): HTMLElement {
  const logo = el('span', { className: 'logo' })
  logo.innerHTML = logoSvg(28)
  return el('div', { className: 'header' }, logo, el('span', { className: 'name', textContent: 'autor.ai' }))
}

const CHECK =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

function done(text: string, tone: 'success' | 'muted'): HTMLElement {
  const s = el('span', { className: `status ${tone}` })
  s.innerHTML = CHECK
  s.append(text)
  return s
}

/**
 * Popup da extensão: o perfil da aba ativa ("Perfil da página") com Adicionar e, no Instagram, a lista de
 * quem ele segue para marcar e importar (um por vez, como pela tela de Inspiração).
 */
export async function mountPopup(app: HTMLElement, deps: PopupDeps): Promise<void> {
  const { send, page } = deps
  const status = (await send({ type: 'status' })) as Status

  if (!status.signedIn) {
    app.replaceChildren(
      header(),
      el(
        'div',
        { className: 'card' },
        el('p', { className: 'title', textContent: 'Guarde inspiração enquanto navega' }),
        el('p', {
          className: 'muted',
          textContent: 'Entre com sua conta do autor.ai para importar perfis do Instagram e do LinkedIn.',
        }),
      ),
      button('Entrar no autor.ai', 'primary', () => void send({ type: 'login' }).then(() => window.close())),
    )
    return
  }

  const footer = el(
    'div',
    { className: 'footer' },
    el('span', { className: 'who', textContent: `${status.email} · ${status.companyName}` }),
    button('Sair', 'small', () => void send({ type: 'signOut' }).then(() => mountPopup(app, deps))),
  )
  const top: Node[] = [header()]
  if (status.companies.length > 1) {
    const select = el('select')
    for (const c of status.companies) {
      select.append(el('option', { value: c.id, textContent: c.name, selected: c.id === status.companyId }))
    }
    select.onchange = () => void send({ type: 'setCompany', companyId: select.value }).then(() => mountPopup(app, deps))
    top.push(el('label', { className: 'field' }, 'Importar em', select))
  }

  let info: PageInfo | null
  try {
    info = await page.info()
  } catch {
    app.replaceChildren(
      ...top,
      el(
        'div',
        { className: 'card' },
        el('p', { className: 'title', textContent: 'Recarregue a página' }),
        el('p', {
          className: 'muted',
          textContent: 'A extensão foi instalada ou atualizada depois que esta aba abriu. Recarregue e abra de novo.',
        }),
      ),
      footer,
    )
    return
  }

  if (!info) {
    app.replaceChildren(
      ...top,
      el(
        'div',
        { className: 'card' },
        el('p', { className: 'title', textContent: 'Abra um perfil no Instagram ou no LinkedIn' }),
        el('p', {
          className: 'muted',
          textContent: 'Aqui aparecem o perfil da página e, no Instagram, quem ele segue para você escolher quem importar.',
        }),
      ),
      button('Ver minha inspiração', 'primary', deps.openApp),
      footer,
    )
    return
  }

  const existing = new Set(((await send({ type: 'existing', platform: info.platform })) as Existing).handles)
  const add = (handle: string, name: string | null) =>
    send({ type: 'add', input: profileUrl(info.platform, handle), displayName: name }) as Promise<AddResult>

  // Perfil da página
  const action = el('div', { className: 'row-action' })
  const renderPageAction = () => {
    if (existing.has(info.handle)) return action.replaceChildren(done('Já é inspiração', 'muted'))
    const b = button('Adicionar', 'small primary', async () => {
      b.disabled = true
      b.textContent = 'Adicionando…'
      const res = await add(info.handle, info.name)
      if (res.ok) {
        existing.add(info.handle)
        action.replaceChildren(done(res.already ? 'Já é inspiração' : 'Adicionado', res.already ? 'muted' : 'success'))
        syncBox(info.handle)
      } else {
        action.replaceChildren(el('span', { className: 'status error', textContent: errorText(res.error) }), b)
        b.disabled = false
        b.textContent = 'Adicionar'
      }
    })
    action.replaceChildren(b)
  }
  renderPageAction()
  const pageCard = el(
    'div',
    { className: 'card profile' },
    avatar(info.avatar, info.handle, 'md'),
    el(
      'div',
      { className: 'ident' },
      el('span', { className: 'handle', textContent: info.handle }),
      ...(info.name ? [el('span', { className: 'sub', textContent: info.name })] : []),
    ),
    action,
  )
  const sections: Node[] = [el('p', { className: 'label', textContent: 'Perfil da página' }), pageCard]

  // Perfis que ele segue
  const boxes = new Map<string, HTMLInputElement>()
  const names = new Map<string, string | null>()
  const selected = new Set<string>()
  const syncBox = (handle: string) => {
    const b = boxes.get(handle)
    if (b && existing.has(handle)) {
      b.checked = true
      b.disabled = true
      b.title = 'Já é inspiração'
    }
  }

  if (info.platform === 'instagram') {
    const count = info.following.available && info.following.count !== null ? ` (${info.following.count})` : ''
    const list = el('div', { className: 'list' })
    const more = el('div', { className: 'more' })
    const note = el('p', { className: 'note' })
    const importBtn = button('Importar', 'primary', () => void importSelected())
    let busy = false
    let nextMaxId: string | null = null
    let loading = false

    const renderImport = () => {
      importBtn.textContent = selected.size ? `Importar ${plural(selected.size, 'perfil', 'perfis')}` : 'Importar'
      importBtn.disabled = busy || selected.size === 0
    }

    const addRow = (u: FollowUser) => {
      if (boxes.has(u.handle) || u.handle === info.handle) return
      const box = el('input', { type: 'checkbox', className: 'check' })
      box.dataset.handle = u.handle
      box.onchange = () => {
        if (box.checked) selected.add(u.handle)
        else selected.delete(u.handle)
        renderImport()
      }
      boxes.set(u.handle, box)
      names.set(u.handle, u.name)
      syncBox(u.handle)
      list.append(
        el(
          'label',
          { className: 'item' },
          box,
          avatar(u.avatar, u.handle),
          el(
            'span',
            { className: 'ident' },
            el('span', { className: 'handle', textContent: u.handle }),
            ...(u.name ? [el('span', { className: 'sub', textContent: u.name })] : []),
          ),
        ),
      )
    }

    const load = async () => {
      if (loading) return
      loading = true
      more.replaceChildren(el('span', { className: 'spin' }))
      const res = await page.following(nextMaxId)
      loading = false
      if ('error' in res) {
        more.replaceChildren(
          el('p', {
            className: 'note',
            textContent:
              res.error === 'private'
                ? 'Esse perfil é privado: o Instagram não mostra quem ele segue.'
                : 'Não deu para carregar a lista: o perfil pode ser privado ou o Instagram limitou as consultas. Tente de novo em alguns minutos.',
          }),
        )
        return
      }
      res.users.forEach(addRow)
      nextMaxId = res.nextMaxId
      more.replaceChildren(...(nextMaxId ? [button('Carregar mais', 'ghost', () => void load())] : []))
      if (!boxes.size) more.replaceChildren(el('p', { className: 'note', textContent: 'Ele não segue ninguém.' }))
    }
    // Rolou até perto do fim: carrega a próxima página sozinho.
    list.onscroll = () => {
      if (nextMaxId && list.scrollTop + list.clientHeight > list.scrollHeight - 80) void load()
    }

    async function importSelected() {
      busy = true
      const queue = [...selected]
      let ok = 0
      let failed = 0
      for (const [i, handle] of queue.entries()) {
        note.textContent = `Importando ${i + 1} de ${queue.length}…`
        renderImport()
        const res = await add(handle, names.get(handle) ?? null)
        const box = boxes.get(handle)
        if (res.ok) {
          ok++
          existing.add(handle)
          selected.delete(handle)
          syncBox(handle)
          if (handle === info!.handle) renderPageAction()
        } else {
          failed++
          if (box) box.title = errorText(res.error)
        }
      }
      busy = false
      const result = plural(ok, 'importado', 'importados')
      note.replaceChildren(failed ? `${result}, ${plural(failed, 'falhou', 'falharam')}` : result)
      if (ok) note.append(' · ', el('a', { href: '#', textContent: 'Ver no app', onclick: (e: Event) => (e.preventDefault(), deps.openApp()) }))
      renderImport()
    }

    const selectAll = button('Selecionar todos', 'small', () => {
      for (const [handle, box] of boxes) {
        if (box.disabled) continue
        box.checked = true
        selected.add(handle)
      }
      renderImport()
    })

    sections.push(el('div', { className: 'label-row' }, el('p', { className: 'label', textContent: `Perfis que ele segue${count}` }), selectAll))
    if (!info.following.available) {
      selectAll.remove()
      sections.push(
        el('p', {
          className: 'note',
          textContent:
            info.following.reason === 'private'
              ? 'Esse perfil é privado: o Instagram não mostra quem ele segue.'
              : 'Não deu para carregar a lista: o perfil pode ser privado ou o Instagram limitou as consultas. Tente de novo em alguns minutos.',
        }),
      )
    } else {
      sections.push(el('div', { className: 'card list-card' }, list, more), el('div', { className: 'import' }, note, importBtn))
      renderImport()
      app.replaceChildren(...top, ...sections, footer)
      await load()
      return
    }
  }

  app.replaceChildren(...top, ...sections, footer)
}
