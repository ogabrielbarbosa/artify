'use client'

import { LogIn, SearchX } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, EmptyState, Table, TBody, TCell, TH, THead, TRow, useToast } from '@/components/ui'
import { formatDay, formatRelative } from '@/lib/format'
import { LABELS } from '@/lib/labels'
import type { AdminCompany } from '@/lib/queries/admin'
import { useIsMobile } from '@/lib/use-is-mobile'
import { enterCompany } from '@/lib/workspace'

/** Companies (mapa §9): uma linha por cliente, com "Entrar como". */
export function CompaniesTable({ companies, filtered }: { companies: AdminCompany[]; filtered: boolean }) {
  const { toast } = useToast()
  const [entering, setEntering] = useState<string | null>(null)
  const mobile = useIsMobile()

  async function enter(id: string) {
    if (entering) return
    setEntering(id)
    try {
      await enterCompany(id)
    } catch {
      setEntering(null)
      toast({ title: 'Não foi possível entrar', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  if (companies.length === 0) {
    return filtered ? (
      <EmptyState icon={SearchX} title="Nenhum resultado" description="Nenhuma company com esse nome ou e-mail." />
    ) : (
      <EmptyState title="Nenhum cliente ainda" description="As companies aparecem aqui quando alguém se cadastra." />
    )
  }

  const enterButton = (c: AdminCompany) => (
    <Button
      variant="outline"
      size="sm"
      icon={LogIn}
      loading={entering === c.company_id}
      disabled={entering !== null}
      aria-label={`Entrar como ${c.name}`}
      onClick={() => void enter(c.company_id)}
    >
      Entrar como
    </Button>
  )

  // No celular, um cartão por company (as 7 colunas não cabem).
  if (mobile) {
    return (
      <ul className="flex flex-col gap-2.5">
        {companies.map((c) => (
          <li key={c.company_id} className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
            <div>
              <p className="text-body font-medium text-text-primary">{c.name}</p>
              <p className="text-caption text-text-secondary">
                {[c.owner_email, `criada em ${formatDay(c.created_at)}`].filter(Boolean).join(' · ')}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption">
              <dt className="text-text-tertiary">Conta própria</dt>
              <dd className="text-text-primary">{c.own_handle ? `@${c.own_handle}` : '—'}</dd>
              <dt className="text-text-tertiary">Inspirações · Posts</dt>
              <dd className="font-mono text-text-primary">{`${c.rivals} · ${c.posts}`}</dd>
              <dt className="text-text-tertiary">Último job</dt>
              <dd className="text-text-secondary">{c.last_job_at ? formatRelative(c.last_job_at) : '—'}</dd>
              <dt className="text-text-tertiary">Último acesso</dt>
              <dd className="text-text-secondary">{c.owner_last_sign_in_at ? formatRelative(c.owner_last_sign_in_at) : '—'}</dd>
            </dl>
            {enterButton(c)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Table>
      <THead>
        <TRow className="border-b-0">
          <TH>Company</TH>
          <TH>Conta própria</TH>
          <TH numeric>Inspirações</TH>
          <TH numeric>Posts</TH>
          <TH>Último job</TH>
          <TH>Último acesso</TH>
          {/* Sem `sr-only`: o absoluto escaparia do overflow da tabela e criaria rolagem na página. */}
          <TH aria-label="Ações" />
        </TRow>
      </THead>
      <TBody>
        {companies.map((c) => (
          <TRow key={c.company_id}>
            <TCell className="h-auto min-w-56 py-3">
              <p className="text-body font-medium text-text-primary">{c.name}</p>
              <p className="text-caption text-text-secondary">
                {[c.owner_email, `criada em ${formatDay(c.created_at)}`].filter(Boolean).join(' · ')}
              </p>
            </TCell>
            <TCell className="h-auto py-3">
              {c.own_handle ? (
                <div className="flex flex-col items-start gap-1">
                  <span className="text-sm">@{c.own_handle}</span>
                  {c.own_status && (
                    <Badge size="sm" tone={c.own_status === 'active' ? 'success' : c.own_status === 'not_found' ? 'error' : 'warning'}>
                      {LABELS.accountStatus[c.own_status]}
                    </Badge>
                  )}
                </div>
              ) : (
                <span className="text-sm text-text-tertiary">Sem conta própria</span>
              )}
            </TCell>
            <TCell numeric>{c.rivals}</TCell>
            <TCell numeric>{c.posts}</TCell>
            <TCell className="text-sm text-text-secondary">{c.last_job_at ? formatRelative(c.last_job_at) : '—'}</TCell>
            <TCell className="text-sm text-text-secondary">
              {c.owner_last_sign_in_at ? formatRelative(c.owner_last_sign_in_at) : '—'}
            </TCell>
            <TCell className="text-right">{enterButton(c)}</TCell>
          </TRow>
        ))}
      </TBody>
    </Table>
  )
}
