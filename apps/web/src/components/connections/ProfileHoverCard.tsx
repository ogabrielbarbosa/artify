'use client'

import { HoverCard } from 'radix-ui'
import { useRef, useState, type ReactNode } from 'react'
import { Avatar, type AvatarSize } from '@/components/ui'
import { popoverPanelClass } from '@/components/ui/dropdown-menu'
import { avatarUrl } from '@/lib/avatar'
import { cn } from '@/lib/cn'
import type { AccountListItem } from '@/lib/queries/connections'
import { ProfileHeader } from './ProfileHeader'

export type ProfileHoverCardProps = {
  account: AccountListItem
  /** Tamanho do avatar da linha, em px. */
  avatarSize: AvatarSize
  /** O @ e o que vem junto dele (a área que também abre o cartão). */
  children: ReactNode
  className?: string
}

/**
 * Avatar + @ de uma conta; passar o mouse ou focar abre o cartão do perfil. O Radix não abre no
 * toque, então o avatar é um botão que alterna o cartão (o clique do mouse é ignorado: o hover já abriu).
 */
export function ProfileHoverCard({ account, avatarSize, children, className }: ProfileHoverCardProps) {
  const [open, setOpen] = useState(false)
  const pointer = useRef<string | null>(null)
  return (
    <HoverCard.Root open={open} onOpenChange={setOpen} openDelay={300} closeDelay={150}>
      <HoverCard.Trigger asChild>
        <div className={cn('flex min-w-0 items-center gap-3', className)}>
          <button
            type="button"
            aria-label={`Ver perfil de @${account.handle}`}
            onPointerDown={(e) => {
              pointer.current = e.pointerType
            }}
            onClick={() => {
              const wasMouse = pointer.current === 'mouse'
              pointer.current = null
              if (!wasMouse) setOpen((v) => !v)
            }}
            className="shrink-0 cursor-default rounded-full outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Avatar name={account.display_name ?? account.handle} src={avatarUrl(account.avatar_path)} size={avatarSize} />
          </button>
          {children}
        </div>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className={cn(popoverPanelClass, 'w-[min(22rem,calc(100vw-1.5rem))] p-4')}
        >
          <ProfileHeader account={account} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  )
}
