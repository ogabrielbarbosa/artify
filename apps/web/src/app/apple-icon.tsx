import { brandIcon } from '@/lib/brand-icon'

export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

/** Tela de Início do iPhone (o iOS arredonda sozinho; sem transparência). */
export default function AppleIcon() {
  return brandIcon(180)
}
