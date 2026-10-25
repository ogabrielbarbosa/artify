'use client'

import { useSyncExternalStore } from 'react'

/** Abaixo do `md` do Tailwind (768 px): o "celular" do app. */
const QUERY = '(max-width: 767px)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia?.(QUERY)
  mq?.addEventListener('change', onChange)
  return () => mq?.removeEventListener('change', onChange)
}

/**
 * Para trocar o que se renderiza (tabela × cartões), não só o estilo: no servidor e sem `matchMedia`
 * vale o desktop. Para só esconder ou mostrar, prefira `md:hidden`/`max-md:hidden`.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(QUERY).matches ?? false,
    () => false,
  )
}
