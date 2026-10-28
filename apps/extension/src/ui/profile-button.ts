import type { AddResult, Existing, Msg, Platform, Status } from '../lib/messages'
import { errorText, profileUrl } from './text'

export type Send = (m: Msg) => Promise<unknown>
/** `displayName` pode ser lido na hora do clique (a SPA ainda está montando o cabeçalho quando o botão entra). */
export type ProfileInfo = { platform: Platform; handle: string; displayName: string | null | (() => string | null) }

/** Botão "Adicionar à inspiração" do perfil aberto. `root` é o shadow root do host (ou um elemento, nos testes). */
export async function mountProfileButton(
  root: ParentNode,
  send: Send,
  profile: ProfileInfo,
): Promise<{ refresh: () => Promise<void> }> {
  const wrap = document.createElement('div')
  wrap.className = 'wrap'
  const msg = document.createElement('div')
  msg.className = 'msg'
  const button = document.createElement('button')
  button.type = 'button'
  wrap.append(msg, button)
  root.append(wrap)

  const show = (label: string, disabled = false) => {
    button.textContent = label
    button.disabled = disabled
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
      show('Adicionando…', true)
      const res = (await send({
        type: 'add',
        input: profileUrl(profile.platform, profile.handle),
        displayName: typeof profile.displayName === 'function' ? profile.displayName() : profile.displayName,
      })) as AddResult
      if (res.ok) return show(res.already ? 'Já é inspiração' : 'Adicionado', true)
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
    if (handles.includes(profile.handle)) return show('Já é inspiração', true)
    ready()
  }

  await refresh()
  return { refresh }
}
