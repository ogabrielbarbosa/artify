import { browser } from 'wxt/browser'
import { WEB_URL } from '../../src/config'
import type { Msg, Status } from '../../src/lib/messages'
import { logoSvg } from '../../src/ui/logo'
import { fontFaces } from '../../src/ui/styles'

const app = document.getElementById('app')!
const send = (m: Msg) => browser.runtime.sendMessage(m) as Promise<unknown>

const fonts = document.createElement('style')
fonts.textContent = fontFaces((file) => `/fonts/${file}`)
document.head.append(fonts)

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

function header(): HTMLElement {
  const logo = el('span')
  logo.innerHTML = logoSvg(28)
  return el('div', { className: 'header' }, logo, el('span', { className: 'name', textContent: 'autor.ai' }), el('span', { className: 'tag', textContent: 'Inspiração' }))
}

function button(text: string, kind: 'primary' | 'ghost', onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className: `btn ${kind}`, textContent: text })
  b.onclick = onClick
  return b
}

async function render() {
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
          textContent: 'Entre com sua conta do autor.ai para adicionar perfis do Instagram e do LinkedIn com um clique.',
        }),
      ),
      button('Entrar no autor.ai', 'primary', () => void send({ type: 'login' }).then(() => window.close())),
    )
    return
  }

  const account = el(
    'div',
    { className: 'account' },
    el('span', { className: 'avatar', textContent: status.email.charAt(0) }),
    el(
      'div',
      { className: 'who' },
      el('span', { className: 'email', textContent: status.email }),
      el('span', { className: 'company', textContent: status.companyName }),
    ),
  )
  const card = el('div', { className: 'card' }, account)
  if (status.companies.length > 1) {
    const select = el('select')
    for (const c of status.companies) {
      select.append(el('option', { value: c.id, textContent: c.name, selected: c.id === status.companyId }))
    }
    select.onchange = () => void send({ type: 'setCompany', companyId: select.value }).then(render)
    card.append(el('label', { className: 'field' }, 'Adicionar em', select))
  }

  const tip = (n: string, text: string) => el('li', {}, el('span', { className: 'dot', textContent: n }), text)
  app.replaceChildren(
    header(),
    card,
    el(
      'ul',
      { className: 'tips' },
      tip('1', 'Abra um perfil no Instagram ou no LinkedIn e clique em “Adicionar à inspiração”.'),
      tip('2', 'No Instagram, abra “Seguindo” para marcar vários de uma vez.'),
    ),
    button('Ver minha inspiração', 'primary', () => void browser.tabs.create({ url: `${WEB_URL}/conexoes/inspiracao` })),
    button('Sair', 'ghost', () => void send({ type: 'signOut' }).then(render)),
  )
}

void render()
