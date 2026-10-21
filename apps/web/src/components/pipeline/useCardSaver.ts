'use client'

import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/api'
import type { CardFormat, CardStatus, PlatformName } from '@/lib/labels'
import type { ApiCard, CardContent, CardPatch } from '@/lib/queries/pipeline'

export const SAVE_DEBOUNCE_MS = 800

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict'
export type Patch = Omit<CardPatch, 'expectedUpdatedAt'>
export type Draft = {
  platform: PlatformName
  title: string
  format: CardFormat
  status: CardStatus
  content: CardContent
  research: string
}

const isEmpty = (p: Patch) => Object.keys(p).length === 0

/** Junta patches na ordem: o mais novo vence; trocar o formato descarta o conteúdo do formato antigo. */
function merge(older: Patch, newer: Patch): Patch {
  const base = { ...older }
  if (newer.format !== undefined) delete base.content
  return { ...base, ...newer }
}

export type SaverDeps = {
  create: (input: Draft & { title: string }) => Promise<ApiCard>
  update: (v: { id: string; patch: CardPatch }) => Promise<ApiCard>
  getDraft: () => Draft
  onCreated: (card: ApiCard) => void
  onConflict: () => void
  onInvalidPost: () => void
}

/**
 * Salvamento automático: junta as edições e manda um PATCH depois de 800 ms parados (ou na hora,
 * para formato/status/post), sempre com o `updated_at` conhecido em `expectedUpdatedAt`. Um PATCH
 * por vez; o que chega no meio vai no seguinte. Em `409 conflict` para de salvar de vez (até
 * recarregar, que remonta o editor). Card novo: o primeiro salvamento (com título) é o POST.
 */
export function useCardSaver(init: { id: string | null; updatedAt: string | null }, deps: SaverDeps) {
  const [state, setState] = useState<SaveState>(init.id ? 'saved' : 'idle')
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const depsRef = useRef(deps)
  useEffect(() => {
    depsRef.current = deps
  })

  const [saver] = useState(() => {
    const s = {
      id: init.id,
      updatedAt: init.updatedAt,
      pending: {} as Patch,
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
      busy: false,
      stopped: false,
    }

    function settle() {
      s.busy = false
      if (s.stopped) return
      if (!isEmpty(s.pending)) void run()
      else setState('saved')
    }

    async function run(): Promise<void> {
      clearTimeout(s.timer)
      s.timer = undefined
      if (s.busy || s.stopped) return
      const d = depsRef.current

      if (!s.id) {
        const draft = d.getDraft()
        s.pending = {}
        // Sem título o card não existe ainda.
        if (!draft.title.trim()) return setState('idle')
        s.busy = true
        setState('saving')
        try {
          const card = await d.create({ ...draft, title: draft.title.trim() })
          s.id = card.id
          s.updatedAt = card.updatedAt
          setSavedAt(new Date())
          d.onCreated(card)
        } catch {
          s.busy = false
          return setState('error')
        }
        return settle()
      }

      if (isEmpty(s.pending)) return setState('saved')
      const sent = s.pending
      s.pending = {}
      s.busy = true
      setState('saving')
      try {
        const card = await d.update({ id: s.id, patch: { ...sent, expectedUpdatedAt: s.updatedAt ?? undefined } })
        s.updatedAt = card.updatedAt
        setSavedAt(new Date())
      } catch (err) {
        if (err instanceof ApiError && err.code === 'conflict') {
          s.busy = false
          s.stopped = true
          s.pending = {}
          setState('conflict')
          d.onConflict()
          return
        }
        if (err instanceof ApiError && err.code === 'invalid_post') {
          // O post recusado sai; o resto do que ia junto segue.
          const rest = { ...sent }
          delete rest.publishedPostId
          s.pending = merge(rest, s.pending)
          d.onInvalidPost()
          return settle()
        }
        // Falha passageira: guarda o que não foi e tenta de novo na próxima edição.
        s.pending = merge(sent, s.pending)
        s.busy = false
        return setState('error')
      }
      settle()
    }

    return {
      queue(patch: Patch, immediate = false) {
        if (s.stopped) return
        s.pending = merge(s.pending, patch)
        setState('pending')
        clearTimeout(s.timer)
        if (immediate) void run()
        else s.timer = setTimeout(() => void run(), SAVE_DEBOUNCE_MS)
      },
      /**
       * Fechar o editor manda o que estiver pendente (no debounce ou sobrado de uma falha). Em
       * andamento, o PATCH atual já emenda o resto ao terminar.
       */
      flushNow() {
        if (s.busy || s.stopped || isEmpty(s.pending)) return
        void run()
      },
      /** Apagou o card: nada mais sai. */
      stop() {
        clearTimeout(s.timer)
        s.stopped = true
      },
    }
  })

  useEffect(() => () => saver.flushNow(), [saver])
  return { state, savedAt, queue: saver.queue, stop: saver.stop }
}
