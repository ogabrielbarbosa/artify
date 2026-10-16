/**
 * URL pública da foto no bucket `avatars`; null sem caminho. Sem rede.
 *
 * Monta à mão o mesmo que `storage.from('avatars').getPublicUrl(path)`: assim serve em server
 * components e com o Supabase mockado nos testes.
 */
export function avatarUrl(path: string | null): string | null {
  if (!path) return null
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '')
  if (!base) return null
  return `${base}/storage/v1/object/public/avatars/${path}`
}
