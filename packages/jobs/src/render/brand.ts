import type { Sql } from '@repo/db'
import type { Brand } from '@repo/render/hash'
import type { AvatarStore } from '../avatars.js'

/**
 * Marca do slide: nome e @ da conta própria da rede do card e a foto do
 * bucket `avatars` (192×192 PNG). Sem foto ou foto que falha → iniciais.
 */
export async function loadBrand(
  deps: { sql: Sql; avatars: AvatarStore },
  companyId: string,
  platform: string,
): Promise<Brand> {
  const [acc] = await deps.sql<{ display_name: string | null; handle: string; avatar_path: string | null; is_verified: boolean }[]>`
    select display_name, handle, avatar_path, is_verified from public.account
    where company_id = ${companyId} and platform = ${platform} and kind = 'own'
    limit 1`
  const [co] = await deps.sql<{ name: string }[]>`select name from public.company where id = ${companyId}`
  let avatarPng: Uint8Array | null = null
  if (acc?.avatar_path) {
    const raw = await deps.avatars.read(acc.avatar_path)
    const { avatarToPng } = await import('@repo/render')
    avatarPng = raw ? await avatarToPng(raw) : null
    if (!avatarPng) console.warn(`render_carousel: foto da conta não carregou (${acc.avatar_path}); usando iniciais`)
  }
  return {
    displayName: acc?.display_name?.trim() || acc?.handle || co?.name || '',
    handle: acc?.handle ?? '',
    avatarPng,
    isVerified: acc?.is_verified ?? false,
  }
}
