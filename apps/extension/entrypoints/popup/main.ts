import { browser } from 'wxt/browser'
import { WEB_URL } from '../../src/config'
import type { Msg, Status } from '../../src/lib/messages'

const app = document.getElementById('app')!
const send = (m: Msg) => browser.runtime.sendMessage(m) as Promise<unknown>

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props)
}

async function render() {
  const status = (await send({ type: 'status' })) as Status
  app.replaceChildren(el('h1', { textContent: 'autor.ai' }))
  if (!status.signedIn) {
    const login = el('button', { type: 'button', textContent: 'Entrar no autor.ai' })
    login.onclick = () => void send({ type: 'login' }).then(() => window.close())
    app.append(el('p', { className: 'muted', textContent: 'Entre para adicionar perfis à sua inspiração.' }), login)
    return
  }
  app.append(el('p', { className: 'muted', textContent: status.email }))
  if (status.companies.length > 1) {
    const select = el('select')
    for (const c of status.companies) select.append(el('option', { value: c.id, textContent: c.name, selected: c.id === status.companyId }))
    select.onchange = () => void send({ type: 'setCompany', companyId: select.value }).then(render)
    app.append(select)
  } else {
    app.append(el('p', { textContent: status.companyName }))
  }
  app.append(
    el('p', {
      className: 'muted',
      textContent: 'Abra um perfil no Instagram ou no LinkedIn para adicionar. No Instagram, abra “Seguindo” para escolher vários.',
    }),
    el('a', { className: 'button', href: `${WEB_URL}/conexoes/inspiracao`, target: '_blank', textContent: 'Ver minha inspiração' }),
  )
  const out = el('button', { type: 'button', className: 'secondary', textContent: 'Sair' })
  out.onclick = () => void send({ type: 'signOut' }).then(render)
  app.append(out)
}

void render()
