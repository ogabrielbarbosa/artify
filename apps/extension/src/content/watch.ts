import { browser } from 'wxt/browser'
import type { ContentScriptContext } from 'wxt/utils/content-script-context'
import { pageProfile, type PageProfile } from '../lib/detect'
import type { Msg } from '../lib/messages'
import { profileDisplayName } from '../lib/profile-name'
import { mountProfileButton } from '../ui/profile-button'
import { PROFILE_BUTTON_CSS } from '../ui/styles'

export const send = (m: Msg) => browser.runtime.sendMessage(m)

/** Instagram e LinkedIn são SPAs: reage à troca de URL e ao DOM (com debounce de 300 ms). */
export function watchPage(ctx: ContentScriptContext, sync: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(sync, 300)
  }
  ctx.addEventListener(window, 'wxt:locationchange', later)
  const observer = new MutationObserver(later)
  observer.observe(document.body, { childList: true, subtree: true })
  ctx.onInvalidated(() => {
    observer.disconnect()
    clearTimeout(timer)
  })
  sync()
}

/** Um botão por perfil aberto: troca quando a URL passa para outro perfil e some fora de perfil. */
export function createProfileSlot() {
  let current: { key: string; host: HTMLElement; ui: Promise<{ refresh: () => Promise<void> }> } | null = null
  const clear = () => {
    current?.host.remove()
    current = null
  }
  const show = (profile: PageProfile | null) => {
    const key = profile ? `${profile.platform}:${profile.handle}` : null
    if (current?.key === key) return
    clear()
    if (!profile || !key) return
    const host = document.createElement('autor-ai-button')
    const shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = PROFILE_BUTTON_CSS
    shadow.append(style)
    document.body.append(host)
    const ui = mountProfileButton(shadow, send, {
      ...profile,
      displayName: () => profileDisplayName(document, profile.platform),
    })
    current = { key, host, ui }
  }
  /** Sessão mudou (entrou, saiu ou trocou de company em outra aba). */
  const refresh = () => void current?.ui.then((b) => b.refresh())
  return { show, clear, refresh }
}

/** A sessão e a company ficam no `storage.local` do service worker: qualquer mudança lá relê o estado. */
export function onSessionChange(ctx: ContentScriptContext, cb: () => void) {
  const listener = (_changes: unknown, area: string) => {
    if (area === 'local') cb()
  }
  browser.storage.onChanged.addListener(listener)
  ctx.onInvalidated(() => browser.storage.onChanged.removeListener(listener))
}

export const currentProfile = () => pageProfile(location.href)
