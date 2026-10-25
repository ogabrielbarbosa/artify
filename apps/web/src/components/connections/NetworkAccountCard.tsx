'use client'

import { Check, Link2Off, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert, Badge, Button, ConfirmDialog, Input, LinkedinIcon, PlatformIcon } from '@/components/ui'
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
  /** Linha da conta, montada por quem tem os dados. */
  children?: ReactNode
  /** Formulário do modo limitado (@ ou link sem conexão): só quando o servidor não tem as chaves da rede e não há conta. */
  limitedForm?: ReactNode
  /** Versão do onboarding (sem a moldura de cartão). */
  compact?: boolean
}

function Perm({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {ok ? <Check aria-label="sim" className="size-4 text-success" /> : <X aria-label="não" className="size-4 text-text-tertiary" />}
      {children}
    </li>
  )
}

/**
 * F — uma rede em Conexões → Minhas redes: conta e conexão oficial num cartão só.
 * Conectada → Desconectar; sem conexão (nunca, desconectada, vencida ou desfeita)
 * → Conectar. Nada de Reconectar: para renovar, desconecta e conecta de novo.
 */
export function NetworkAccountCard(p: NetworkAccountCardProps) {
  const { platform, available, connection, account, scheduledCount, busy, onConnect, onDisconnect, children, limitedForm, compact } = p
  const name = NAME[platform]
  const [confirm, setConfirm] = useState(false)
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [ignored, setIgnored] = useState(() => readIgnored(connection?.id))

  // Desconectado pelo usuário (revogado sem erro) conta como sem conexão.
  const conn = connection && !(connection.status === 'revoked' && !connection.last_error) ? connection : null
  const broken = conn !== null && conn.status !== 'active'
  const connectLabel = platform === 'instagram' ? 'Conectar com Instagram' : 'Conectar LinkedIn'

  let badge: ReactNode = null
  if (account && conn && !broken) badge = <Badge tone="success" size="sm">{platform === 'instagram' ? 'Oficial' : 'Conectado'}</Badge>
  else if (account && conn) badge = <Badge tone="error" size="sm">Desconectado</Badge>
  else if (account) badge = <Badge tone="neutral" size="sm">Desconectado</Badge>

  function submitLink(e: FormEvent) {
    e.preventDefault()
    if (!link.trim()) {
      setLinkError('Cole o link do seu perfil (linkedin.com/in/seu-nome)')
      return
    }
    onConnect(link.trim())
  }

  const connectButton = (
    <div>
      <Button onClick={() => onConnect()} loading={busy}>
        {connectLabel}
      </Button>
    </div>
  )

  let body: ReactNode
  if (!account) {
    if (!available) {
      body = limitedForm
    } else if (platform === 'instagram') {
      body = (
        <>
          <p className="text-body text-text-secondary">
            Conecte sua conta profissional: o autor.ai lê seus posts e métricas direto do Instagram e publica no horário.
          </p>
          {connectButton}
        </>
      )
    } else {
      body = (
        <form onSubmit={submitLink} noValidate className="flex flex-col gap-3">
          <p className="text-body text-text-secondary">
            Conectamos sua conta para publicar e lemos seus posts pelo link público.
          </p>
          <Input
            label="Link do seu perfil"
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
            error={linkError}
          />
          <div>
            <Button type="submit" loading={busy}>
              {connectLabel}
            </Button>
          </div>
        </form>
      )
    }
  } else if (!conn || broken) {
    // Sem conexão, vencida ou desfeita: só Conectar (no LinkedIn, com a conta que já existe).
    body = (
      <>
        {children}
        {conn && broken && (
          <Alert
            tone="error"
            title={conn.status === 'expired' ? 'A conexão venceu' : 'A conexão foi desfeita'}
            description={[
              conn.last_error ? (ERROR_TEXT[conn.last_error] ?? conn.last_error) : null,
              scheduledCount > 0 ? `${scheduledCount} agendado(s) vão falhar se você não conectar de novo.` : null,
            ]
              .filter(Boolean)
              .join(' ')}
          />
        )}
        {available && connectButton}
      </>
    )
  } else {
    const mismatch =
      platform === 'linkedin' && !ignored && !sameName(conn.display_name, account.display_name) && account.display_name && conn.display_name
    body = (
      <>
        {children}
        <div className="flex flex-col gap-0.5">
          <span className="text-caption text-text-secondary">
            Conectado{conn.connected_by_name ? ` por ${conn.connected_by_name}` : ''} em {ddmm(conn.connected_at)}
            {conn.expires_at ? ` · Vale até ${ddmm(conn.expires_at)}` : ''}
          </span>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-text-secondary">
          <Perm ok={conn.can_publish}>Publicar</Perm>
          {platform === 'instagram' && <Perm ok={conn.can_read_insights}>Métricas</Perm>}
          {platform === 'instagram' && <Perm ok={conn.can_manage_comments}>Comentários</Perm>}
        </ul>
        {mismatch && (
          <Alert
            tone="warning"
            title={`O perfil in/${account.handle} é de ${account.display_name}, mas você entrou no LinkedIn como ${conn.display_name}. Confira o link.`}
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  try {
                    localStorage.setItem(IGNORE_KEY(conn.id), '1')
                  } catch {
                    /* sem storage: some só nesta visita */
                  }
                  setIgnored(true)
                }}
              >
                Ignorar
              </Button>
            }
          />
        )}
        {!conn.can_publish && (
          <Alert
            tone="warning"
            title="Você desmarcou a permissão de publicar"
            description="Desconecte e conecte de novo aceitando a permissão para agendar posts."
          />
        )}
        {conn.expiring_soon && conn.expires_at && (
          <Alert
            tone="warning"
            title={`A conexão vence em ${ddmm(conn.expires_at)}`}
            description="Depois disso, conecte de novo para não perder os agendamentos."
          />
        )}
        <div>
          <Button variant="outline" onClick={() => setConfirm(true)}>
            <Link2Off className="size-4" />
            Desconectar
          </Button>
        </div>
      </>
    )
  }

  return (
    <section
      aria-label={name}
      className={compact ? 'flex flex-col gap-4' : 'flex flex-col gap-4 rounded-lg border border-border bg-surface p-5'}
    >
      <header className="flex items-center gap-2">
        <PlatformIcon platform={platform} className="size-5" />
        <h2 className="text-body font-semibold text-text-primary">{name}</h2>
        {badge}
      </header>
      {body}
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
