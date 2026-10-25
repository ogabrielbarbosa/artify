'use client'

import { EllipsisVertical, Link2Off } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  LinkedinIcon,
  PlatformIcon,
} from '@/components/ui'
import { sameName } from '@/lib/name-check'
import type { Platform } from '@/lib/platform'
import type { NetworkConnection } from '@/lib/queries/networks'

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
  /** OAuth; no LinkedIn sem conta, com o link do perfil. */
  onConnect: (profileUrl?: string) => void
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
  const { platform, available, connection, account, scheduledCount, busy, onConnect, onDisconnect, children, notice, limitedForm } = p
  const name = NAME[platform]
  const [confirm, setConfirm] = useState(false)
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [ignored, setIgnored] = useState(() => readIgnored(connection?.id))

  // Desconectado pelo usuário (revogado sem erro) conta como sem conexão.
  const conn = connection && !(connection.status === 'revoked' && !connection.last_error) ? connection : null
  const broken = conn !== null && conn.status !== 'active'
  const live = conn && !broken ? conn : null
  const active = live !== null
  const connectLabel = platform === 'instagram' ? 'Conectar com Instagram' : 'Conectar LinkedIn'

  function submitLink(e: FormEvent) {
    e.preventDefault()
    if (!link.trim()) {
      setLinkError('Cole o link do seu perfil (linkedin.com/in/seu-nome)')
      return
    }
    onConnect(link.trim())
  }

  const connectButton = (
    <Button onClick={() => onConnect()} loading={busy}>
      {connectLabel}
    </Button>
  )

  // O meio da linha (a conta ou o convite) e a ação à direita.
  let main: ReactNode
  let action: ReactNode = null
  if (account) {
    main = children
    if (live) {
      action = (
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
    } else if (available) {
      action = connectButton
    }
  } else if (!available) {
    main = limitedForm
  } else if (platform === 'instagram') {
    main = (
      <p className="flex items-center gap-2 text-caption text-text-secondary">
        <PlatformIcon platform={platform} className="size-3.5 shrink-0 text-text-tertiary" />
        Conecte sua conta profissional para ler posts e métricas direto do Instagram e publicar no horário.
      </p>
    )
    action = connectButton
  } else {
    main = (
      <form onSubmit={submitLink} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <Input
          aria-label="Link do seu perfil"
          icon={LinkedinIcon}
          value={link}
          onChange={(e) => {
            setLink(e.target.value)
            setLinkError(null)
          }}
          placeholder="linkedin.com/in/seu-nome"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          wrapperClassName="sm:flex-1"
          error={linkError}
        />
        <Button type="submit" loading={busy}>
          {connectLabel}
        </Button>
      </form>
    )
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
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">{main}</div>
        {account && !active && (
          <Badge tone={broken ? 'error' : 'neutral'} size="sm">
            Desconectado
          </Badge>
        )}
        {action && <div className="shrink-0">{action}</div>}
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
