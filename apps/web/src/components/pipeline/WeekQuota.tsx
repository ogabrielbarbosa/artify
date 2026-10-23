'use client'

import Link from 'next/link'
import { useWeekQuota } from '@/lib/queries/pipeline'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Cabeçalho do quadro: o que já saiu, o que está agendado e a meta da semana (seg–dom, São Paulo). */
export function WeekQuota({ companyId }: { companyId: string }) {
  const q = useWeekQuota(companyId).data
  if (!q) return null
  if (q.target === null)
    return (
      <Link href="/configuracoes#meu-negocio" className="text-sm text-text-secondary underline-offset-4 hover:underline">
        Defina quantos conteúdos por semana em Meu negócio
      </Link>
    )
  return (
    <p className="text-sm text-text-secondary">
      {`Semana: ${plural(q.published, 'publicado', 'publicados')} · ${plural(q.planned, 'agendado', 'agendados')} · meta ${q.target}`}
    </p>
  )
}
