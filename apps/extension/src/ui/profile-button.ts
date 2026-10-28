import { WEB_URL } from '../config'
import type { AddResult, Existing, Msg, Platform, Status } from '../lib/messages'
import { logoSvg } from './logo'
import { errorText, profileUrl } from './text'

export type Send = (m: Msg) => Promise<unknown>
/** `displayName` pode ser lido na hora do clique (a SPA ainda está montando o cabeçalho quando o botão entra). */
export type ProfileInfo = { platform: Platform; handle: string; displayName: string | null | (() => string | null) }

type State = 'idle' | 'busy' | 'done' | 'already'

const CHECK =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

/**
 * Pílula "Adicionar à inspiração" do perfil aberto, no visual do app. `root` é o shadow root do host (ou um
 * elemento, nos testes). O texto do botão é só o rótulo: ícone e spinner não têm texto.
 */
export async function mountProfileButton(
  root: ParentNode,
  send: Send,
  profile: ProfileInfo,
): Promise<{ refresh: () => Promise<void> }> {
  const wrap = document.createElement('div')
  wrap.className = 'wrap'
  const msg = document.createElement('div')
  msg.className = 'msg'
  msg.setAttribute('role', 'alert')
  const pill = document.createElement('div')
  pill.className = 'pill'
  const logo = document.createElement('span')
  logo.className = 'logo'
  logo.innerHTML = logoSvg(24)
  const button = document.createElement('button')
  button.type = 'button'
  const spin = document.createElement('span')
  spin.className = 'spin'
  const label = document.createElement('span')
  button.innerHTML = CHECK
  button.append(spin, label)
  const link = document.createElement('a')
  link.className = 'link'
  link.href = `${WEB_URL}/conexoes/inspiracao`
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.textContent = 'Ver no app'
  pill.append(logo, button, link)
  wrap.append(msg, pill)
  root.append(wrap)

  const show = (text: string, state: State = 'idle') => {
    label.textContent = text
    button.dataset.state = state
    pill.dataset.state = state
    button.disabled = state !== 'idle'
  }
  let onClick = () => {}
  button.addEventListener('click', () => onClick())

  const signedOut = () => {
    show('Entrar no autor.ai')
    onClick = () => void send({ type: 'login' })
  }
  const ready = () => {
    show('Adicionar à inspiração')
    onClick = async () => {
      msg.textContent = ''
      show('Adicionando…', 'busy')
      const res = (await send({
        type: 'add',
        input: profileUrl(profile.platform, profile.handle),
        displayName: typeof profile.displayName === 'function' ? profile.displayName() : profile.displayName,
      })) as AddResult
      if (res.ok) return res.already ? show('Já é inspiração', 'already') : show('Adicionado', 'done')
      if (res.error === 'signed_out') return signedOut()
      msg.textContent = errorText(res.error)
      ready()
    }
  }

  /** Lê a sessão e a lista; roda de novo quando a pessoa entra ou sai em outra aba. */
  async function refresh() {
    msg.textContent = ''
    const status = (await send({ type: 'status' })) as Status
    if (!status.signedIn) return signedOut()
    const { handles } = (await send({ type: 'existing', platform: profile.platform })) as Existing
    if (handles.includes(profile.handle)) return show('Já é inspiração', 'already')
    ready()
  }

  await refresh()
  return { refresh }
}
