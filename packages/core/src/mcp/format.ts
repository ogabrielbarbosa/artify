/** Convenções de saída das tools do MCP: datas no fuso de São Paulo e mensagens de erro. */

const TZ = 'America/Sao_Paulo'

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/**
 * ISO 8601 com o offset de America/Sao_Paulo (ex.: `2026-10-15T09:30:00-03:00`).
 * Aceita `Date` ou string do Postgres; nulo continua nulo.
 */
export function toSaoPauloIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const p = Object.fromEntries(parts.formatToParts(date).map((x) => [x.type, x.value])) as Record<string, string>
  const local = `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`
  // Diferença entre o relógio local (lido como UTC) e o instante real, em minutos.
  const wholeSeconds = Math.floor(date.getTime() / 1000) * 1000
  const offsetMin = Math.round((Date.parse(`${local}Z`) - wholeSeconds) / 60_000)
  const sign = offsetMin < 0 ? '-' : '+'
  const abs = Math.abs(offsetMin)
  const hh = String(Math.floor(abs / 60)).padStart(2, '0')
  const mm = String(abs % 60).padStart(2, '0')
  return `${local}${sign}${hh}:${mm}`
}

/** Códigos de erro das tools (spec §3 + `invalid_body`, `not_configured` e `internal`). */
export type ToolErrorCode =
  | 'invalid_handle'
  | 'invalid_url'
  | 'invalid_subreddit'
  | 'account_exists'
  | 'subreddit_exists'
  | 'not_found'
  | 'invalid_content'
  | 'invalid_post'
  | 'conflict'
  | 'company_required'
  | 'forbidden'
  | 'rate_limited'
  | 'invalid_body'
  | 'not_configured'
  | 'internal'

/** O que a mensagem diz ao modelo para fazer (orientações do spec §3). */
const GUIDANCE: Record<ToolErrorCode, string> = {
  invalid_handle: 'Esse @ não parece válido. Peça ao usuário o @ correto do Instagram.',
  invalid_url: 'Esse link não parece um post do Instagram. Peça ao usuário o link correto.',
  invalid_subreddit: 'Esse subreddit não parece válido. Peça ao usuário o nome correto.',
  account_exists: 'Essa conta já está cadastrada. Para atualizar os dados, use `sync_account`.',
  subreddit_exists: 'Esse subreddit já está cadastrado; siga em frente.',
  not_found: 'Não encontrado nesta company. Confira o id ou o @; para um post fora da biblioteca, use `analyze_post_url`.',
  invalid_content: 'O `content` não segue o schema do formato. Corrija o campo indicado e tente de novo.',
  invalid_post: 'Esse post não serve para esta ação. Confira o id do post.',
  conflict: 'Conflito com o estado atual. Releia o item e tente de novo.',
  company_required: 'Há mais de uma company possível. Passe `company` com o id, o nome ou o @ da conta própria de uma das opções.',
  forbidden: 'Sem acesso a essa company. Informe o usuário.',
  rate_limited: 'Limite de 10 ações de coleta por minuto atingido. Espere 1 minuto antes de tentar de novo.',
  invalid_body: 'Os argumentos não seguem o schema da tool. Corrija o campo indicado e tente de novo.',
  not_configured: 'Recurso não configurado neste servidor (busca semântica sem Gemini). Use `list_posts` com filtros.',
  internal: 'Erro interno ao executar a tool. Tente de novo em instantes; se persistir, informe o usuário.',
}

export function toolErrorMessage(code: ToolErrorCode, detail?: string): string {
  return detail ? `${GUIDANCE[code]} Detalhe: ${detail}` : GUIDANCE[code]
}

const nf = new Intl.NumberFormat('pt-BR')
/** Número para o texto do resumo (`1.234`); nulo vira "desconhecido". */
export const fmtNumber = (n: number | null) => (n === null ? 'desconhecido' : nf.format(n))
