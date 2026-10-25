'use client'

import { EllipsisVertical, Link2Off } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PlatformIcon,
} from '@/components/ui'
import { sameName } from '@/lib/name-check'
import type { Platform } from '@/lib/platform'
import type { NetworkConnection } from '@/lib/queries/networks'
import { LinkedInMatch } from './LinkedInMatch'

const NAME: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }
const ddmm = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(iso))

const ERROR_TEXT: Record<string, string> = {
  decrypt_failed: 'A chave de segurança do servidor mudou; conecte de novo.',
}

const IGNORE_KEY = (connectionId: string) => `autorai_namecheck_ignored:${connectionId}`
function readIgnored(connectionId: string | undefined): boolean {
  if (!connectionId) return false
  try {
    return localStorage.getItem(IGNORE_KEY(connectionId)) === '1'
  } catch {
    return false
  }
}

export type NetworkAccountCardProps = {
  platform: Platform
  /** O servidor tem as chaves da rede (`/v1/connections/availability`). */
  available: boolean
  connection: NetworkConnection | null
  /** Conta própria da rede (oficial ou pelo @/link). */
  account: { handle: string; display_name: string | null } | null
  scheduledCount: number
  busy?: boolean
  /** OAuth (o mesmo botão nas duas redes). */
  onConnect: () => void
  /** LinkedIn conectado sem perfil: liga o escolhido no "É um destes?" (handle) ou o link colado. */
  onConfirmProfile?: (a: { handle?: string; profileUrl?: string }) => Promise<void>
  onDisconnect: () => Promise<void> | void
  /** Resumo da conta (perfil, seguidores, status), montado por quem tem os dados. */
  children?: ReactNode
  /** Aviso da conta (ex.: perfil não encontrado), abaixo da linha. */
  notice?: ReactNode
  /** Formulário do modo limitado (@ ou link sem conexão): só quando o servidor não tem as chaves da rede e não há conta. */
  limitedForm?: ReactNode
}

/**
 * F — uma rede em Conexões → Minhas redes: uma linha com a rede, o resumo da conta e a ação.
 * Conectada → menu ⋮ com Desconectar; sem conexão (nunca, desconectada, vencida ou desfeita)
 * → Conectar. Nada de Reconectar: para renovar, desconecta e conecta de novo.
 */
export function NetworkAccountCard(p: NetworkAccountCardProps) {
  const { platform, available, connection, account, scheduledCount, busy, onConnect, onConfirmProfile, onDisconnect, children, notice, limitedForm } = p
  const name = NAME[platform]
  const [confirm, setConfirm] = useState(false)
  const [ignored, setIgnored] = useState(() => readIgnored(connection?.id))

  // Desconectado pelo usuário (revogado sem erro) conta como sem conexão.
  const conn = connection && !(connection.status === 'revoked' && !connection.last_error) ? connection : null
  const broken = conn !== null && conn.status !== 'active'
  const live = conn && !broken ? conn : null
  const active = live !== null
  const connectLabel = platform === 'instagram' ? 'Conectar com Instagram' : 'Conectar LinkedIn'

  const connectButton = (
    <Button onClick={() => onConnect()} loading={busy}>
      {connectLabel}
    </Button>
  )

  const menu = live && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" icon={EllipsisVertical} aria-label={`Ações do ${name}`} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64">
            <p className="px-2.5 py-1.5 text-caption text-text-tertiary">
              Conectado em {ddmm(live.connected_at)}
              {live.expires_at ? ` · vale até ${ddmm(live.expires_at)}` : ''}
            </p>
            <DropdownMenuItem icon={Link2Off} destructive onSelect={() => setConfirm(true)}>
              Desconectar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )

  // O meio da linha (a conta ou o convite) e a ação à direita.
  let main: ReactNode
  let action: ReactNode = null
  if (account) {
    main = children
    action = live ? menu : available ? connectButton : null
  } else if (live) {
    // LinkedIn conectado antes de achar o perfil: o que o OAuth devolveu (foto e nome).
    main = (
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={live.display_name ?? name} src={live.picture_url} size={32} />
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center gap-1.5">
            <PlatformIcon platform={platform} className="size-3.5 shrink-0 text-text-tertiary" />
            <span className="truncate text-body font-medium text-text-primary">{live.display_name ?? name}</span>
          </div>
          {live.profile_status === 'searching' && (
            <span className="text-caption text-text-secondary">Lendo seus posts em instantes</span>
          )}
        </div>
      </div>
    )
    action = menu
  } else if (!available) {
    main = limitedForm
  } else {
    main = (
      <p className="flex items-center gap-2 text-caption text-text-secondary">
        <PlatformIcon platform={platform} className="size-3.5 shrink-0 text-text-tertiary" />
        {platform === 'instagram'
          ? 'Conecte sua conta profissional para ler posts e métricas direto do Instagram e publicar no horário.'
          : 'Conecte seu LinkedIn para ler posts e métricas e publicar no horário.'}
      </p>
    )
    action = connectButton
  }

  const mismatch =
    live &&
    platform === 'linkedin' &&
    account &&
    !ignored &&
    account.display_name &&
    live.display_name &&
    !sameName(live.display_name, account.display_name)

  const alerts: ReactNode[] = []
  if (notice) alerts.push(notice)
  if (!account && live?.profile_status === 'needs_confirmation') {
    alerts.push(
      <LinkedInMatch
        key="match"
        candidates={live.profile_candidates ?? []}
        onConfirm={onConfirmProfile ?? (async () => {})}
      />,
    )
  }
  if (account && conn && broken) {
    alerts.push(
      <Alert
        key="broken"
        tone="error"
        title={conn.status === 'expired' ? 'A conexão venceu' : 'A conexão foi desfeita'}
        description={[
          conn.last_error ? (ERROR_TEXT[conn.last_error] ?? conn.last_error) : null,
          scheduledCount > 0 ? `${scheduledCount} agendado(s) vão falhar se você não conectar de novo.` : null,
        ]
          .filter(Boolean)
          .join(' ')}
      />,
    )
  }
  if (mismatch && live && account) {
    alerts.push(
      <Alert
        key="mismatch"
        tone="warning"
        title={`O perfil in/${account.handle} é de ${account.display_name}, mas você entrou no LinkedIn como ${live.display_name}. Confira o link.`}
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              try {
                localStorage.setItem(IGNORE_KEY(live.id), '1')
              } catch {
                /* sem storage: some só nesta visita */
              }
              setIgnored(true)
            }}
          >
            Ignorar
          </Button>
        }
      />,
    )
  }
  if (live && account && !live.can_publish) {
    alerts.push(
      <Alert
        key="publish"
        tone="warning"
        title="Você desmarcou a permissão de publicar"
        description="Desconecte e conecte de novo aceitando a permissão para agendar posts."
      />,
    )
  }
  if (live && account && live.expiring_soon && live.expires_at) {
    alerts.push(
      <Alert
        key="expiring"
        tone="warning"
        title={`A conexão vence em ${ddmm(live.expires_at)}`}
        description="Depois disso, conecte de novo para não perder os agendamentos."
      />,
    )
  }

  return (
    <section aria-label={name} className="flex flex-col gap-3 px-4 py-3.5">
      {/* No celular o resumo ocupa a linha e o selo e o botão descem (lado a lado não cabem). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:flex-nowrap">
        <div className="min-w-0 flex-1 max-sm:basis-full">{main}</div>
        {account && !active && (
          <Badge tone={broken ? 'error' : 'neutral'} size="sm" className="shrink-0">
            Desconectado
          </Badge>
        )}
        {action && <div className="shrink-0 max-sm:ml-auto">{action}</div>}
      </div>
      {alerts}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Desconectar o ${name}?`}
        description={`${scheduledCount} card(s) agendado(s) no ${name} vão falhar no horário. A conta e os posts ficam; a coleta volta a ser pelo ${platform === 'instagram' ? '@' : 'link'}. O token é apagado do autor.ai; para tirar o acesso também do lado do ${name}, vá em Configurações → Apps e sites.`}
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
