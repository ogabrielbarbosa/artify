'use client'

import { useState } from 'react'
import { Alert, Button } from '@/components/ui'
import { sameName } from '@/lib/name-check'

type Side = { id: string; display_name: string | null } | null | undefined

const keyOf = (ig: string, li: string) => `autorai_namecheck_ignored:cross:${ig}:${li}`
function readIgnored(key: string | null): boolean {
  if (!key) return false
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/**
 * F — cruzamento: o Instagram e o LinkedIn da conta própria parecem de pessoas
 * diferentes? Aviso que não bloqueia; "Sim, sou eu" some e lembra neste navegador
 * (marca no Instagram e nome no LinkedIn é comum).
 */
export function CrossNetworkNameCheck({ instagram, linkedin }: { instagram: Side; linkedin: Side }) {
  const key = instagram && linkedin ? keyOf(instagram.id, linkedin.id) : null
  const [ignored, setIgnored] = useState(() => readIgnored(key))
  if (!instagram || !linkedin || ignored || sameName(instagram.display_name, linkedin.display_name)) return null
  return (
    <Alert
      tone="warning"
      title={`Seu Instagram é de ${instagram.display_name} e seu LinkedIn de ${linkedin.display_name}. São a mesma pessoa?`}
      description="Se um dos dois não for seu, use Trocar no cartão da rede."
      action={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            try {
              localStorage.setItem(key!, '1')
            } catch {
              /* sem storage: some só nesta visita */
            }
            setIgnored(true)
          }}
        >
          Sim, sou eu
        </Button>
      }
    />
  )
}
