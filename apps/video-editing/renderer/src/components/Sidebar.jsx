import { useState } from 'react'
import { LayoutGrid, Clapperboard, AudioLines, LayoutTemplate, LogOut, ExternalLink, ChevronsUpDown } from 'lucide-react'
import { Logo } from './ui'
import { cn, initials } from '../lib/util'

const NAV = [
  { id: 'content', label: 'Meus conteúdos', icon: LayoutGrid, key: '⌘1' },
  { id: 'editor', label: 'Editor de vídeo', icon: Clapperboard, key: '⌘2' },
  { id: 'voice', label: 'Voz', icon: AudioLines, key: '⌘3' },
  { id: 'canva', label: 'Canva', icon: LayoutTemplate, key: '⌘4' },
]

export default function Sidebar({ section, onSection, user, onLogout }) {
  const [menu, setMenu] = useState(false)
  return (
    <aside className="relative flex w-[236px] shrink-0 flex-col border-r border-border bg-[#0b0b0d]">
      <div className="drag h-11 shrink-0" />
      <div className="drag px-5 pb-6"><Logo size={26} /></div>
      <nav className="flex flex-col gap-0.5 px-3">
        <p className="mb-1.5 px-2.5 text-overline font-medium tracking-[0.8px] text-text-tertiary uppercase">Criar</p>
        {NAV.map((n) => {
          const Icon = n.icon
          const on = section === n.id
          return (
            <button key={n.id} onClick={() => onSection(n.id)}
              className={cn('group relative flex h-9 cursor-pointer items-center gap-3 rounded-sm px-2.5 text-sm font-medium transition-colors',
                on ? 'bg-surface text-text-primary shadow-[inset_0_0_0_1px_#ffffff14]' : 'text-text-secondary hover:bg-muted hover:text-text-primary')}>
              {on && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-[3px] bg-brand" />}
              <Icon className={cn('size-[17px]', on ? 'text-brand' : 'text-text-tertiary group-hover:text-text-secondary')} />
              {n.label}
              <span className="ml-auto text-micro text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100">{n.key}</span>
            </button>
          )
        })}
      </nav>
      <div className="mt-auto p-3">
        {menu && (
          <div className="absolute right-3 bottom-[76px] left-3 z-20 rounded-md border border-border-strong bg-popover p-1.5 shadow-overlay animate-pop-in">
            <button onClick={() => { setMenu(false); window.artify.openWeb('/dashboard') }} className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xs px-2.5 text-sm text-text-secondary hover:bg-muted hover:text-text-primary"><ExternalLink className="size-4" />Abrir o artify no navegador</button>
            <button onClick={() => { setMenu(false); onLogout() }} className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xs px-2.5 text-sm text-text-secondary hover:bg-error-muted hover:text-error"><LogOut className="size-4" />Sair da conta</button>
          </div>
        )}
        <button onClick={() => setMenu((m) => !m)} className="flex w-full cursor-pointer items-center gap-3 rounded-md border border-border bg-surface p-2.5 text-left transition-colors hover:border-border-strong">
          <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-[linear-gradient(135deg,#e4ff57,#a8c23a)] font-display text-sm font-semibold text-brand-foreground">{initials(user.name || user.email)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{user.name || user.email}</span>
            <span className="block truncate text-caption text-text-tertiary">{user.company?.name || user.email}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-text-tertiary" />
        </button>
      </div>
    </aside>
  )
}
