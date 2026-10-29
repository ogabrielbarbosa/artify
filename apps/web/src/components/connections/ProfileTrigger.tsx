'use client'

import { ExternalLink, LayoutGrid } from 'lucide-react'
import Link from 'next/link'
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { Avatar, Drawer, type AvatarSize } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { cn } from '@/lib/cn'
import { kindTabHref } from '@/lib/library-url'
import { accountLabel, profileUrl } from '@/lib/platform'
import type { AccountListItem } from '@/lib/queries/connections'
import { LinkedInProfile } from './LinkedInProfile'
import { ProfileHeader } from './ProfileHeader'

const OpenProfile = createContext<(() => void) | null>(null)

const linkClass =
  'inline-flex items-center gap-1.5 self-start rounded-xs text-caption font-medium text-text-secondary outline-none hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring'

/** Posts filtrados pela conta, na aba do tipo dela (Meus posts ou Conteúdos dos perfis). */
export const libraryHref = (a: Pick<AccountListItem, 'id' | 'kind'>) => {
  const href = kindTabHref(a.kind)
  return `${href}${href.includes('?') ? '&' : '?'}conta=${encodeURIComponent(a.id)}`
}

/** Tudo da conta: no LinkedIn o perfil completo (com experiências); no Instagram o cabeçalho e o link. */
function ProfileDetails({ account }: { account: AccountListItem }) {
  return (
    <div className="flex flex-col gap-6">
      {account.platform === 'linkedin' ? (
        <LinkedInProfile account={account} />
      ) : (
        <div className="flex flex-col gap-3">
          <ProfileHeader account={account} />
          <a href={profileUrl(account)} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Abrir no Instagram
            <ExternalLink aria-hidden className="size-3" />
          </a>
        </div>
      )}
      <Link href={libraryHref(account)} className={linkClass}>
        <LayoutGrid aria-hidden className="size-3.5" />
        Ver posts
      </Link>
    </div>
  )
}

export type ProfileTriggerProps = {
  account: AccountListItem
  /** Tamanho do avatar da linha, em px. */
  avatarSize: AvatarSize
  /** O nome (`ProfileName`) e o que vem junto dele. */
  children: ReactNode
  className?: string
}

/**
 * Avatar + nome de uma conta. Clicar no avatar ou no nome (`ProfileName`) abre o drawer lateral
 * com todas as informações do perfil.
 */
export function ProfileTrigger({ account, avatarSize, children, className }: ProfileTriggerProps) {
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const show = () => setOpen(true)
  return (
    <OpenProfile.Provider value={show}>
      <div ref={row} className={cn('flex min-w-0 items-center gap-3', className)}>
        {/* O nome é o controle do teclado; o avatar é só um atalho de clique (fora do Tab). */}
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Ver perfil de ${accountLabel(account)}`}
          onClick={show}
          className="shrink-0 cursor-pointer rounded-full"
        >
          <Avatar name={account.display_name ?? account.handle} src={avatarUrl(account.avatar_path)} size={avatarSize} />
        </button>
        {children}
      </div>
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title={accountLabel(account)}
        onCloseAutoFocus={(e) => {
          // O foco volta para o nome, que é o controle do teclado da linha.
          const name = row.current?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')
          if (name) {
            e.preventDefault()
            name.focus()
          }
        }}
      >
        <ProfileDetails account={account} />
      </Drawer>
    </OpenProfile.Provider>
  )
}

/** O @/identificador da conta como botão que abre o drawer (dentro de `ProfileTrigger`). */
export function ProfileName({ account, className }: { account: AccountListItem; className?: string }) {
  const open = useContext(OpenProfile)
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => open?.()}
      className={cn(
        'cursor-pointer truncate rounded-xs text-left text-body font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
    >
      {accountLabel(account)}
    </button>
  )
}
