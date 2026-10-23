'use client'

import { Check, Link2Off, RefreshCw, X } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Alert, Button, ConfirmDialog, PlatformIcon } from '@/components/ui'
import type { NetworkConnection } from '@/lib/queries/networks'
import type { Platform } from '@/lib/platform'

const NAME: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }
const ddmm = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(iso))

const ERROR_TEXT: Record<string, string> = {
  decrypt_failed: 'A chave de segurança do servidor mudou; reconecte.',
}

export type NetworkCardProps = {
  platform: Platform
  available: boolean
  connection: NetworkConnection | null
  ownAccount: { handle: string; display_name: string | null } | null
  scheduledCount: number
  busy?: boolean
  onConnect: () => void
  onDisconnect: () => Promise<void> | void
}

function Perm({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {ok ? <Check aria-label="sim" className="size-4 text-success" /> : <X aria-label="não" className="size-4 text-text-tertiary" />}
      {children}
    </li>
  )
}

/** Cartão de uma rede em `/conectar/redes` (um estado por linha da tabela do spec §9.1). */
export function NetworkCard({ platform, available, connection, ownAccount, scheduledCount, busy, onConnect, onDisconnect }: NetworkCardProps) {
  const [confirm, setConfirm] = useState(false)
  const name = NAME[platform]

  let body
  if (!available) {
    body = <p className="text-body text-text-secondary">Conexão com o {name} indisponível neste ambiente</p>
  } else if (platform === 'linkedin' && !ownAccount) {
    body = (
      <p className="text-body text-text-secondary">
        Cadastre seu perfil do LinkedIn em{' '}
        <Link href="/conexoes" className="underline underline-offset-2">
          Conexões
        </Link>{' '}
        antes
      </p>
    )
  } else if (!connection || (connection.status === 'revoked' && !connection.last_error)) {
    body = (
      <>
        <p className="text-body text-text-secondary">
          {platform === 'instagram'
            ? 'Conecte para o autor.ai publicar no horário e, em breve, trazer métricas oficiais e comentários.'
            : 'Conecte para o autor.ai publicar seus posts no horário.'}
        </p>
        <div>
          <Button onClick={onConnect} loading={busy}>
            Conectar {name}
          </Button>
        </div>
      </>
    )
  } else {
    const broken = connection.status !== 'active'
    body = (
      <>
        <div className="flex flex-col gap-0.5">
          <span className="text-body font-medium text-text-primary">
            {connection.username ? `@${connection.username}` : (connection.display_name ?? ownAccount?.display_name ?? name)}
          </span>
          <span className="text-caption text-text-secondary">
            Conectado{connection.connected_by_name ? ` por ${connection.connected_by_name}` : ''} em {ddmm(connection.connected_at)}
            {connection.expires_at ? ` · Vale até ${ddmm(connection.expires_at)}` : ''}
          </span>
        </div>
        <ul className="flex flex-col gap-1 text-caption text-text-secondary">
          <Perm ok={connection.can_publish}>Publicar</Perm>
          {platform === 'instagram' && <Perm ok={connection.can_read_insights}>Métricas</Perm>}
          {platform === 'instagram' && <Perm ok={connection.can_manage_comments}>Comentários</Perm>}
        </ul>
        {!broken && !connection.can_publish && (
          <Alert tone="warning" title="Você desmarcou a permissão de publicar" description="Reconecte e aceite a permissão para agendar posts." />
        )}
        {!broken && connection.expiring_soon && connection.expires_at && (
          <Alert tone="warning" title={`Reconecte até ${ddmm(connection.expires_at)} para não perder os agendamentos`} />
        )}
        {broken && (
          <Alert
            tone="error"
            title={connection.status === 'expired' ? 'A conexão venceu' : 'A conexão foi desfeita'}
            description={[
              connection.last_error ? (ERROR_TEXT[connection.last_error] ?? connection.last_error) : null,
              scheduledCount > 0 ? `${scheduledCount} agendado(s) vão falhar se você não reconectar.` : null,
            ]
              .filter(Boolean)
              .join(' ')}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onConnect} loading={busy}>
            <RefreshCw className="size-4" />
            Reconectar
          </Button>
          {!broken && (
            <Button variant="outline" onClick={() => setConfirm(true)}>
              <Link2Off className="size-4" />
              Desconectar
            </Button>
          )}
        </div>
      </>
    )
  }

  return (
    <section aria-label={name} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5">
      <header className="flex items-center gap-2">
        <PlatformIcon platform={platform} className="size-5" />
        <h2 className="text-body font-semibold text-text-primary">{name}</h2>
      </header>
      {body}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Desconectar o ${name}?`}
        description={
          `${scheduledCount} card(s) agendado(s) no ${name} vão falhar no horário. O token é apagado do autor.ai; para tirar o acesso também do lado do ${name}, vá em Configurações → Apps e sites.`
        }
        confirmLabel="Desconectar"
        destructive
        onConfirm={async () => {
          await onDisconnect()
          setConfirm(false)
        }}
      />
    </section>
  )
}
