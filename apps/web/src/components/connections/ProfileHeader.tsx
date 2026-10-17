'use client'

import { BadgeCheck } from 'lucide-react'
import { Avatar, Metric } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import type { AccountListItem } from '@/lib/queries/connections'
import { Bio, BioLink } from './Bio'
import { LinkedInProfile } from './LinkedInProfile'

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

/** Cabeçalho do perfil: no Instagram foto, @, nome, números, bio e link; no LinkedIn, o perfil compacto. */
export function ProfileHeader({ account }: { account: AccountListItem }) {
  if (account.platform === 'linkedin') return <LinkedInProfile account={account} compact />
  const name = account.display_name ?? account.handle
  return (
    <div className="flex items-start gap-4">
      <Avatar name={name} src={avatarUrl(account.avatar_path)} size={64} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-section font-medium text-text-primary">@{account.handle}</span>
            {account.is_verified && (
              <span role="img" aria-label="Conta verificada" className="inline-flex text-brand-blue">
                <BadgeCheck className="size-4.5" aria-hidden />
              </span>
            )}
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
  )
}
