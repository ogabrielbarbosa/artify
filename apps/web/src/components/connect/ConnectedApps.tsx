'use client'

import { Unplug } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, EmptyState, OriginBadge, Skeleton, Table, TBody, TCell, TH, THead, TRow, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDay, formatRelative } from '@/lib/format'
import { assistantLabel } from '@/lib/labels'
import { useConnectedApps, useRevokeGrant, type ConnectedApp } from '@/lib/queries/oauth'

const RECENT_MS = 7 * 24 * 3_600_000

function LastUse({ at, now }: { at: string | null; now: number }) {
  const recent = at !== null && now - new Date(at).getTime() < RECENT_MS
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className={cn('size-1.5 rounded-full', recent ? 'bg-success' : 'bg-text-tertiary')} />
      {at ? formatRelative(at) : 'Nunca usado'}
    </span>
  )
}

function AppRow({ app, now, onRevoke }: { app: ConnectedApp; now: number; onRevoke: () => void }) {
  const label = assistantLabel(app.clientName)
  return (
    <TRow>
      <TCell>
        <span className="flex min-w-0 items-center gap-2.5">
          <OriginBadge origin="mcp" originDetail={label} />
          {/* O nome registrado pelo cliente, quando diz mais que o rótulo (ex.: "ChatGPT Connector"). */}
          {app.clientName && app.clientName !== label && (
            <span className="truncate text-sm text-text-secondary max-md:hidden">OAuth · {app.clientName}</span>
          )}
        </span>
      </TCell>
      <TCell className="whitespace-nowrap max-md:hidden">{formatDay(app.grantedAt)}</TCell>
      <TCell>
        <LastUse at={app.lastUsedAt} now={now} />
      </TCell>
      <TCell className="text-right max-md:px-2">
        {/* No celular só o ícone: a tabela cabe em 375 sem rolar. */}
        <Button
          variant="ghost"
          size="sm"
          icon={Unplug}
          aria-label="Revogar"
          onClick={onRevoke}
          className="text-error hover:bg-error-muted hover:text-error max-md:w-8 max-md:px-0"
        >
          <span className="max-md:hidden">Revogar</span>
        </Button>
      </TCell>
    </TRow>
  )
}

/** "Apps conectados": cliente, conectado em, último uso (auditoria do MCP) e Revogar. */
export function ConnectedApps({ userId }: { userId: string }) {
  const apps = useConnectedApps(userId)
  const revoke = useRevokeGrant(userId)
  const { toast } = useToast()
  const [target, setTarget] = useState<ConnectedApp | null>(null)
  // Referência do "recente" (ponto verde): fixa na montagem, a render fica pura.
  const [now] = useState(() => Date.now())
  const targetLabel = target ? assistantLabel(target.clientName) : ''
  const count = apps.data?.length ?? 0

  function confirmRevoke() {
    if (!target) return
    const label = targetLabel
    revoke.mutate(target.clientId, {
      onSuccess: () => {
        setTarget(null)
        toast({ title: 'Acesso revogado', description: `O ${label} não acessa mais o autor.ai.`, tone: 'success' })
      },
      onError: () => toast({ title: 'Não deu para revogar', description: 'Tente de novo em instantes.', tone: 'error' }),
    })
  }

  return (
    <section aria-labelledby="apps-conectados" className="flex min-w-0 flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="apps-conectados" className="font-display text-section font-medium text-text-primary">
            Apps conectados
          </h2>
          <p className="text-sm text-text-secondary">Assistentes com acesso à sua conta do autor.ai.</p>
        </div>
        {count > 0 && (
          <p className="shrink-0 font-mono text-caption tracking-[0.5px] text-text-tertiary">
            {count} {count === 1 ? 'ativo' : 'ativos'}
          </p>
        )}
      </div>
      {apps.isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" />
      ) : apps.isError ? (
        <EmptyState
          title="Não deu para carregar os apps conectados"
          description="Recarregue a página para tentar de novo."
          action={
            <Button variant="outline" onClick={() => void apps.refetch()}>
              Tentar de novo
            </Button>
          }
        />
      ) : count === 0 ? (
        <EmptyState
          icon={Unplug}
          title="Nenhum assistente conectado ainda"
          description="Siga o passo a passo acima: o assistente aparece aqui depois que você clicar em Permitir."
        />
      ) : (
        <Table aria-label="Apps conectados">
          <THead>
            <TRow>
              <TH>Cliente</TH>
              <TH className="max-md:hidden">Conectado em</TH>
              <TH>Último uso</TH>
              {/* Sem `sr-only` aqui: o span absoluto vazaria da tabela e criaria rolagem na página. */}
              <TH aria-label="Ações" />
            </TRow>
          </THead>
          <TBody>
            {apps.data.map((app) => (
              <AppRow key={app.clientId} app={app} now={now} onRevoke={() => setTarget(app)} />
            ))}
          </TBody>
        </Table>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={`Revogar o acesso do ${targetLabel}?`}
        description={`O ${targetLabel} deixa de ler e de alterar seus dados no autor.ai. Para voltar a usar, conecte de novo pelo passo a passo.`}
        confirmLabel="Revogar acesso"
        confirmIcon={Unplug}
        destructive
        loading={revoke.isPending}
        onConfirm={confirmRevoke}
      />
    </section>
  )
}
