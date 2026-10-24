'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { useToast } from '@/components/ui'
import type { Platform } from '@/lib/platform'
import { CONNECTION_ERRORS } from '@/lib/queries/networks'

const NAME: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }

/**
 * F — volta do OAuth (`?rede=&resultado=&motivo=`): toast de sucesso ou do motivo
 * traduzido e tira esses parâmetros da URL (os outros ficam). Usado em Minhas
 * redes e no passo de redes do onboarding.
 */
export function useConnectionResult(): void {
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const { toast } = useToast()
  const handled = useRef(false)

  useEffect(() => {
    const resultado = params.get('resultado')
    if (!resultado || handled.current) return
    handled.current = true
    const rede = (params.get('rede') ?? '') as Platform
    if (resultado === 'ok') toast({ tone: 'success', title: `${NAME[rede] ?? 'Rede'} conectado` })
    else
      toast({
        tone: 'error',
        title: 'Não deu para conectar',
        description: CONNECTION_ERRORS[params.get('motivo') ?? ''] ?? CONNECTION_ERRORS.internal,
      })
    const rest = new URLSearchParams(params)
    for (const k of ['rede', 'resultado', 'motivo']) rest.delete(k)
    const q = rest.toString()
    router.replace(q ? `${path}?${q}` : path)
  }, [params, path, router, toast])
}
