'use client'

import { ShieldAlert } from 'lucide-react'
import { leaveCompany, useWorkspace } from '@/lib/workspace'

/** Faixa fixa no topo quando o superadmin está "dentro" de uma company alheia. */
export function SuperadminBanner() {
  const ws = useWorkspace()
  if (!ws.actingAsAdmin) return null
  return (
    <section
      aria-label="Modo superadmin"
      className="flex min-h-10 w-full shrink-0 items-center justify-center gap-2.5 bg-brand-orange px-4 py-2 text-sm font-medium text-brand-orange-foreground"
    >
      <ShieldAlert aria-hidden className="size-3.75 shrink-0" />
      <p className="min-w-0 truncate">
        Você está vendo <strong className="font-medium">{ws.companyName}</strong> como admin
      </p>
      <button
        type="button"
        onClick={leaveCompany}
        className="shrink-0 cursor-pointer rounded-xs font-semibold underline-offset-2 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-brand-orange-foreground"
      >
        Sair
      </button>
    </section>
  )
}
