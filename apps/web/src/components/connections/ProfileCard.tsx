'use client'

import { BadgeCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { Avatar, Metric, OriginBadge } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import type { AccountListItem } from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { rowJob, StatusCell } from './AccountRow'
import { Bio, BioLink } from './Bio'

const plural = (n: number | null, one: string, many: string) => (n === 1 ? one : many)

function ProfileMetrics({ account }: { account: AccountListItem }) {
  const { igPostCount, followers, following } = account
  if (igPostCount === null && followers === null && following === null) {
    return <p className="text-body text-text-tertiary">Aguardando a primeira coleta</p>
  }
  const items = [
    { value: igPostCount, label: plural(igPostCount, 'post', 'posts') },
    { value: followers, label: plural(followers, 'seguidor', 'seguidores') },
    { value: following, label: 'seguindo' },
  ]
  return (
    <ul aria-label="Números do perfil" className="flex flex-wrap gap-x-5 gap-y-1 text-body text-text-secondary">
      {items.map(({ value, label }) => (
        <li key={label}>
          <Metric value={value} metric="views" className="font-medium text-text-primary" /> {label}
        </li>
      ))}
    </ul>
  )
}

export type ProfileCardProps = {
  account: AccountListItem
  /** Job ativo da conta (Realtime), se houver. */
  activeJob?: JobRow
  /** Botões do rodapé (Sincronizar perfil, Trocar @). */
  actions?: ReactNode
}

/** Minha conta no estilo do cabeçalho do Instagram: foto, @, nome, números, bio e link. */
export function ProfileCard({ account, activeJob, actions }: ProfileCardProps) {
  const name = account.display_name ?? account.handle
  return (
    <article className="flex flex-col gap-5 rounded-md border border-border bg-surface p-5 md:p-6">
      <div className="flex flex-col items-start gap-4 md:flex-row md:gap-6">
        <Avatar name={name} src={avatarUrl(account.avatar_path)} size={88} />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="truncate text-section font-medium text-text-primary">@{account.handle}</span>
              {account.is_verified && (
                <span role="img" aria-label="Conta verificada" className="inline-flex text-brand-blue">
                  <BadgeCheck className="size-4.5" aria-hidden />
                </span>
              )}
              <OriginBadge origin={account.origin} originDetail={account.origin_detail} />
            </div>
            {(account.display_name || account.category) && (
              <p className="flex flex-wrap items-center gap-x-1.5 text-body text-text-secondary">
                {account.display_name && <span className="font-medium text-text-primary">{account.display_name}</span>}
                {account.display_name && account.category && <span aria-hidden>·</span>}
                {account.category && <span>{account.category}</span>}
              </p>
            )}
          </div>
          <ProfileMetrics account={account} />
          {account.bio && <Bio text={account.bio} />}
          {account.external_url && <BioLink url={account.external_url} />}
        </div>
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-4 md:flex-row md:items-center md:justify-between">
        <StatusCell account={account} job={rowJob(account, activeJob)} />
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </article>
  )
}
