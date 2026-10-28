import type { Platform } from '../lib/messages'

/** URL canônica do perfil: é o `input` que o `addAccount` do core reconhece. */
export function profileUrl(platform: Platform, handle: string): string {
  return platform === 'instagram' ? `https://www.instagram.com/${handle}/` : `https://www.linkedin.com/in/${handle}/`
}

/** Código de erro da api ou do service worker → texto para a pessoa. */
export function errorText(code: string): string {
  switch (code) {
    case 'offline':
      return 'Sem conexão com o autor.ai, tente de novo'
    case 'signed_out':
      return 'Sua sessão acabou: entre no autor.ai de novo'
    case 'invalid_handle':
      return 'Não deu para reconhecer esse perfil'
    case 'unsupported_platform':
      return 'Essa página não é um perfil que dá para adicionar'
    default:
      return 'Não deu para adicionar, tente de novo'
  }
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
