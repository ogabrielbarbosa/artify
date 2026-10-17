import { createLucideIcon, type LucideIcon } from 'lucide-react'
import type { Platform } from '@/lib/platform'
import { InstagramIcon } from './instagram-icon'

/** LinkedIn: o lucide 1.x tirou os ícones de marca; mesmo traçado do lucide antigo. */
export const LinkedinIcon = createLucideIcon('linkedin', [
  ['path', { d: 'M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z', key: 'body' }],
  ['rect', { width: '4', height: '12', x: '2', y: '9', key: 'stem' }],
  ['circle', { cx: '4', cy: '4', r: '2', key: 'dot' }],
])

export const PLATFORM_ICON: Record<Platform, LucideIcon> = { instagram: InstagramIcon, linkedin: LinkedinIcon }

/** Ícone da rede (Instagram ou LinkedIn). */
export function PlatformIcon({ platform, className }: { platform: Platform; className?: string }) {
  const Icon = PLATFORM_ICON[platform]
  return <Icon aria-hidden data-platform={platform} className={className} />
}
