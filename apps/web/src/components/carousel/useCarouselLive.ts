'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { CLAUDE_ACTIVE_MS, type ActivityRow, type CarouselEditorApi } from '@/lib/queries/carousel-editor'

export const cardKey = (companyId: string, cardId: string) => ['carousel-card', companyId, cardId] as const
const TOUCH_MS = 2_000

/** É de outra pessoa ou do assistente (não da própria pessoa no app)? */
export const isRemote = (row: ActivityRow, userId: string) => row.origin !== 'web' || row.created_by !== userId

/**
 * "Ver o Claude criando" (H): escuta a `card_activity` do card pelo Realtime. Em
 * cada linha relê o card, guarda no feed e, se veio de fora, destaca o slide por 2 s.
 */
export function useCarouselLive(
  api: Pick<CarouselEditorApi, 'loadActivity' | 'subscribeActivity'>,
  companyId: string,
  cardId: string,
  userId: string,
  onRemote: (row: ActivityRow) => void,
): { activity: ActivityRow[]; touched: Set<string>; claudeActive: boolean } {
  const qc = useQueryClient()
  const initial = useQuery({ queryKey: ['carousel-activity', companyId, cardId], queryFn: () => api.loadActivity(companyId, cardId) })
  const [live, setLive] = useState<ActivityRow[]>([])
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const [lastMcp, setLastMcp] = useState<number | null>(null)
  const [, setTick] = useState(0)
  const remote = useRef(onRemote)
  useEffect(() => {
    remote.current = onRemote
  })

  useEffect(() => {
    return api.subscribeActivity(companyId, cardId, (row) => {
      setLive((cur) => (cur.some((r) => r.id === row.id) ? cur : [row, ...cur]))
      void qc.invalidateQueries({ queryKey: cardKey(companyId, cardId) })
      if (row.origin === 'mcp') setLastMcp(Date.now())
      if (isRemote(row, userId)) {
        remote.current(row)
        if (row.slide_id) {
          const id = row.slide_id
          setTouched((cur) => new Set(cur).add(id))
          setTimeout(() => setTouched((cur) => {
            const next = new Set(cur)
            next.delete(id)
            return next
          }), TOUCH_MS)
        }
      }
    })
  }, [api, companyId, cardId, userId, qc])

  // O selo "Claude editando agora" some sozinho um minuto depois da última atividade.
  useEffect(() => {
    if (lastMcp === null) return
    const t = setTimeout(() => setTick((n) => n + 1), CLAUDE_ACTIVE_MS)
    return () => clearTimeout(t)
  }, [lastMcp])

  const fromDb = initial.data ?? []
  const activity = [...live, ...fromDb.filter((r) => !live.some((l) => l.id === r.id))]
  const recentDb = fromDb.find((r) => r.origin === 'mcp')
  const last = Math.max(lastMcp ?? 0, recentDb ? Date.parse(recentDb.created_at) : 0)
  const claudeActive = last > 0 && Date.now() - last < CLAUDE_ACTIVE_MS
  return { activity, touched, claudeActive }
}
