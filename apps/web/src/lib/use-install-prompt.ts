'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

/** O `beforeinstallprompt` do Chrome/Edge/Android (fora do lib.dom). */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

/** `prompt`: o navegador instala com um clique · `ios`: só pelo Compartilhar → Adicionar à Tela de Início · `null`: nada a oferecer. */
export type InstallMode = 'prompt' | 'ios' | null

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

const noSubscribe = () => () => {}

/** iPhone, iPod e iPad (o iPadOS se diz Mac, mas tem toque). */
function isIos(): boolean {
  const ua = window.navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && window.navigator.maxTouchPoints > 1)
}

/** "Instalar app": guarda o convite do navegador ou cai no passo a passo do iOS; some quando já instalado. */
export function useInstallPrompt(): { mode: InstallMode; install: () => Promise<void> } {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  // iPhone fora do app: só o passo a passo. Lido do navegador (no servidor, nada).
  const ios = useSyncExternalStore(noSubscribe, () => isIos() && !isStandalone(), () => false)

  useEffect(() => {
    if (isStandalone()) return
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setEvent(e as InstallPromptEvent)
    }
    const onInstalled = () => {
      setEvent(null)
      setInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const install = useCallback(async () => {
    if (!event) return
    await event.prompt()
    // O convite só vale uma vez; aceito ou não, o navegador manda outro se ainda der.
    setEvent(null)
  }, [event])

  return { mode: event ? 'prompt' : ios && !installed ? 'ios' : null, install }
}
