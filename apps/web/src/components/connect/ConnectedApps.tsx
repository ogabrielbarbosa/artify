'use client'

import { Unplug } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, EmptyState, Skeleton, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDay, formatRelative } from '@/lib/format'
import { assistantLabel } from '@/lib/labels'
import { useConnectedApps, useRevokeGrant, type ConnectedApp } from '@/lib/queries/oauth'
import { AssistantLogo } from './AssistantLogo'

const RECENT_MS = 7 * 24 * 3_600_000

function AppItem({ app, now, onRevoke }: { app: ConnectedApp; now: number; onRevoke: () => void }) {
  const label = assistantLabel(app.clientName)
  const recent = app.lastUsedAt !== null && now - new Date(app.lastUsedAt).getTime() < RECENT_MS
  return (
    <li aria-label={label} className="flex items-center gap-3 px-4 py-3.5">
      <AssistantLogo name={label} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-sm font-medium text-text-primary">{label}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-caption text-text-secondary">
          <span className="whitespace-nowrap">Conectado em {formatDay(app.grantedAt)}</span>
          <span aria-hidden className="text-text-tertiary">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className={cn('size-1.5 rounded-full', recent ? 'bg-success' : 'bg-text-tertiary')} />
            {app.lastUsedAt ? `usado ${formatRelative(app.lastUsedAt)}` : 'Nunca usado'}
          </span>
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        icon={Unplug}
        aria-label={`Revogar o acesso do ${label}`}
        onClick={onRevoke}
        className="text-text-tertiary hover:bg-error-muted hover:text-error"
      />
    </li>
  )
}

/** "Apps conectados": um item por assistente com logo, quando conectou, último uso (auditoria do MCP) e Revogar. */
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
    <section aria-labelledby="apps-conectados" className="flex min-w-0 flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="apps-conectados" className="font-display text-section font-medium text-text-primary">
            Apps conectados
          </h2>
          <p className="text-sm text-text-secondary">IAs com acesso à sua conta.</p>
        </div>
        {count > 0 && (
          <p className="shrink-0 font-mono text-caption tracking-[0.5px] text-text-tertiary">
            {count} {count === 1 ? 'ativo' : 'ativos'}
          </p>
        )}
      </div>
      {apps.isPending ? (
        <Skeleton className="h-32 w-full rounded-lg" />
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
          description="Siga o Como conectar: a IA aparece aqui depois que você clicar em Permitir."
        />
      ) : (
        <ul
          aria-label="Apps conectados"
          className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
        >
          {apps.data.map((app) => (
            <AppItem key={app.clientId} app={app} now={now} onRevoke={() => setTarget(app)} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={`Revogar o acesso do ${targetLabel}?`}
        description={`O ${targetLabel} deixa de ler e de alterar seus dados no autor.ai. Para voltar a usar, conecte de novo.`}
        confirmLabel="Revogar acesso"
        confirmIcon={Unplug}
        destructive
        loading={revoke.isPending}
        onConfirm={confirmRevoke}
      />
    </section>
  )
}
