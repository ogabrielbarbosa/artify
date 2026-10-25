import { notFound } from 'next/navigation'
import { brandIcon } from '@/lib/brand-icon'

/** Ícones do manifest (`app/manifest.ts`). */
const ICONS = {
  'icon-192.png': { size: 192, maskable: false },
  'icon-512.png': { size: 512, maskable: false },
  'maskable-512.png': { size: 512, maskable: true },
} as const

export const dynamicParams = false

export function generateStaticParams() {
  return Object.keys(ICONS).map((name) => ({ name }))
}

export async function GET(_req: Request, { params }: RouteContext<'/icons/[name]'>) {
  const icon = ICONS[(await params).name as keyof typeof ICONS]
  if (!icon) notFound()
  return brandIcon(icon.size, { maskable: icon.maskable, rounded: !icon.maskable })
}
