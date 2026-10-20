import type { Platform } from './platform'
import { looseHandle, sameProfile } from './queries/connections'

// Regras leves das linhas do drawer de perfis (espelho de `packages/core/src/normalize.ts`;
// quem valida de verdade é o core ao salvar).

const IG_HANDLE = /^[a-z0-9._]{1,30}$/
const LI_ID = /^[a-z0-9-]{3,100}$/i
const LI_PROFILE = /linkedin\.com\/in\/[a-z0-9-]{3,100}(?:[/?#]|$)/i
/** Caminhos do Instagram que não são perfil. */
const RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct'])

/** Texto colado → uma entrada por perfil (separa por espaço, vírgula e quebra de linha). */
export function splitPasted(text: string): string[] {
  return text.split(/[\s,]+/).filter(Boolean)
}

/** Linha como vai para a api: no LinkedIn, o identificador solto vira o link do perfil. */
export function toInput(line: string, platform: Platform): string {
  const s = line.trim()
  return platform === 'linkedin' && LI_ID.test(s) ? `https://www.linkedin.com/in/${s}` : s
}

/**
 * Motivo de a linha não servir na rede escolhida, ou `null` (vazia ou válida). Ordem: outra rede,
 * formato, sua conta, repetido. `ctx.others` traz só as linhas ANTERIORES (quem chama monta): a
 * primeira ocorrência fica válida e as cópias seguintes levam "Repetido".
 */
export function lineError(
  line: string,
  platform: Platform,
  ctx: { own: { platform: Platform; handle: string }[]; others: string[] },
): string | null {
  const s = line.trim()
  if (!s) return null
  if (platform === 'instagram' && /linkedin\.com\//i.test(s)) return 'Esse link é do LinkedIn'
  if (platform === 'linkedin' && /instagram\.com\//i.test(s)) return 'Esse link é do Instagram'

  const input = toInput(s, platform)
  const handle = looseHandle(input)
  const valid =
    platform === 'linkedin' ? LI_PROFILE.test(input) : IG_HANDLE.test(handle) && !RESERVED.has(handle)
  if (!valid) return 'Não reconhecemos esse perfil'

  if (ctx.own.some((a) => sameProfile(input, a) && a.platform === platform)) return 'Essa é a sua conta'
  if (ctx.others.some((o) => looseHandle(toInput(o, platform)) === handle)) return 'Repetido'
  return null
}
