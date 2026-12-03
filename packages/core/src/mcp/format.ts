/** Convenções de saída das tools do MCP: datas no fuso de São Paulo, erros, métricas nulas e cursor. */

import { z } from 'zod'
import { ActionError } from '../actions/deps.js'

/** Rede de uma conta, post ou card (reexportada de `tools/accounts.ts`). */
export const platformArg = z.enum(['instagram', 'linkedin'])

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
  | 'account_exists'
  | 'own_exists'
  | 'unsupported_platform'
  | 'invalid_format'
  | 'not_found'
  | 'invalid_content'
  | 'invalid_post'
  | 'conflict'
  | 'company_required'
  | 'forbidden'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'invalid_body'
  | 'missing_argument'
  | 'invalid_args'
  | 'not_configured'
  | 'internal'
  | 'not_connected'
  | 'not_publishable'
  | 'account_mismatch'
  | 'own_account_required'
  // I — coletas
  | 'not_cancelable'
  | 'invalid_canvas'
  | 'not_canvas'
  | 'use_canvas'
  | 'already_exists'
  | 'canvas_not_exported'
  | 'stale_export'

/** O que a mensagem diz ao modelo para fazer (orientações do spec §3). */
const GUIDANCE: Record<ToolErrorCode, string> = {
  invalid_handle: 'Esse @ não parece válido. Peça ao usuário o @ do Instagram ou o link do perfil (`linkedin.com/in/…`) correto.',
  invalid_url: 'Esse link não serve para esta ação (para posts, só Instagram ou LinkedIn). Peça ao usuário o link correto.',
  account_exists: 'Essa conta já está cadastrada. Para atualizar: posts com `sync_account`; foto, nome, bio e seguidores com `sync_profile`.',
  own_exists: 'Já existe uma conta própria nessa rede. Remova-a antes de cadastrar outra, ou cadastre a nova como perfil de inspiração (`rival`).',
  unsupported_platform: 'Rede ou tipo de link não suportado. Só perfis pessoais (`linkedin.com/in/…`) do LinkedIn e contas do Instagram.',
  invalid_format: 'Formato inválido para essa rede. Confira os formatos aceitos.',
  not_found: 'Não encontrado nesta company. Confira o id ou o @; para um post fora da biblioteca, use `analyze_post_url`.',
  invalid_content: 'O `content` não segue o schema do formato. Corrija o campo indicado e tente de novo.',
  invalid_post: 'Esse post não serve para esta ação. Confira o id do post.',
  conflict: 'Conflito com o estado atual. Releia o item e tente de novo.',
  company_required: 'Há mais de uma company possível. Passe `company` com o id, o nome ou o @ da conta própria de uma das opções.',
  forbidden: 'Sem acesso a essa company. Informe o usuário.',
  rate_limited: 'Limite de 10 ações de coleta por minuto atingido. Espere 1 minuto antes de tentar de novo.',
  quota_exceeded:
    'Limite diário de imagens geradas por IA atingido (volta amanhã às 0h, horário de Brasília). Busque a imagem por URL (`source: { url }`), que não tem limite.',
  invalid_body: 'Os argumentos não seguem o schema da tool. Corrija o campo indicado e tente de novo.',
  missing_argument:
    'Falta um argumento obrigatório do playbook: chame `list_pipeline`, pergunte à pessoa qual card e chame de novo com `args.card_id` (ou o argumento indicado no detalhe).',
  invalid_args: 'Um argumento do playbook está em formato inválido. Corrija `args` conforme o detalhe e chame de novo.',
  not_configured:
    'Recurso não configurado neste servidor (o detalhe diz qual). Sem busca semântica, use `list_posts` com filtros; sem geração de imagem, busque a imagem por URL (`set_canvas_image` com `source: { url }`).',
  internal: 'Erro interno ao executar a tool. Tente de novo em instantes; se persistir, informe o usuário.',
  not_connected: 'A rede não está conectada (ou a conexão venceu). Peça à pessoa para conectar em Conexões → Minhas redes no app e tente de novo.',
  not_publishable:
    'O card ainda não pode ser publicado. Mostre à pessoa o que falta (detalhe) e peça para ajustar o card ou subir a mídia no app.',
  account_mismatch: 'A conta em que a pessoa entrou na rede não é a conta própria cadastrada. Siga o detalhe.',
  own_account_required: 'Peça à pessoa para informar o link do perfil e conectar em Conexões → Minhas redes no app.',
  not_cancelable: 'Esse job não pode ser cancelado (já terminou, ou o tipo não é uma coleta). Confira com `get_job`.',
  invalid_canvas: 'O carrossel do Canva ficaria inválido (o detalhe diz o campo). Confira com `get_canvas_kit` os estilos, layouts, papéis e limites e tente de novo.',
  not_canvas: 'Esse card não tem carrossel do Canva (ou não é carrossel do Instagram nem documento do LinkedIn). Crie com `create_canvas`, ou use as ferramentas do carrossel antigo.',
  use_canvas: 'Esse carrossel é do Canva: use `get_canvas_kit`, `set_canvas_page` e `edit_canvas` no lugar das ferramentas de slide.',
  already_exists: 'O card já tem carrossel do Canva. Edite com `set_canvas_page`/`edit_canvas`; para recomeçar do zero, `create_canvas` com `replace: true` (confirme com o usuário).',
  canvas_not_exported: 'As imagens deste carrossel do Canva ainda não foram geradas para a versão atual. Peça ao usuário para abrir o carrossel no app artify (aba Canva): as imagens saem sozinhas em segundos; depois tente de novo.',
  stale_export: 'O carrossel mudou durante a exportação. O app gera de novo sozinho.',
}

export function toolErrorMessage(code: ToolErrorCode, detail?: string): string {
  return detail ? `${GUIDANCE[code]} Detalhe: ${detail}` : GUIDANCE[code]
}

const nf = new Intl.NumberFormat('pt-BR')
/** Número para o texto do resumo (`1.234`); nulo vira "desconhecido". */
export const fmtNumber = (n: number | null) => (n === null ? 'desconhecido' : nf.format(n))

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
/** Número curto para o texto do resumo (`1,2 mil`, com espaço comum); nulo vira "—". */
export const fmtCompact = (n: number | null) => (n === null ? '—' : compact.format(n).replace(/\u00a0/g, ' '))

// ---------------------------------------------------------------------------
// Métricas nulas
// ---------------------------------------------------------------------------

/** Por que uma métrica veio nula: curtidas ocultas pela conta, dado não fornecido ou rede que não expõe a métrica (views no LinkedIn). */
export const NullReason = z.enum(['hidden_by_account', 'not_provided', 'not_exposed_by_platform'])
export type NullReason = z.infer<typeof NullReason>

/**
 * Forma única de métrica em todas as tools: campos irmãos `x` e
 * `x_null_reason`. Valor presente → `x_null_reason: null`; nulo → `likes`
 * (e o que deriva de curtidas) vira `hidden_by_account`, o resto `not_provided`.
 * Nunca 0 no lugar de nulo.
 */
export function metricWithReason<K extends string>(
  name: K,
  value: number | null,
  reason: NullReason = name === 'likes' ? 'hidden_by_account' : 'not_provided',
): { [P in K]: number | null } & { [P in `${K}_null_reason`]: NullReason | null } {
  return { [name]: value, [`${name}_null_reason`]: value === null ? reason : null } as never
}

/** Shape Zod dos campos de `metricWithReason` (para o `outputSchema`). */
export function metricFields<const K extends readonly string[]>(
  names: K,
  value: z.ZodType<number | null> = z.number().nullable(),
): { [P in K[number]]: z.ZodType<number | null> } & {
  [P in K[number] as `${P}_null_reason`]: z.ZodNullable<typeof NullReason>
} {
  const shape: Record<string, z.ZodType> = {}
  for (const n of names) {
    shape[n] = value
    shape[`${n}_null_reason`] = NullReason.nullable()
  }
  return shape as never
}

/** Views no LinkedIn: a rede não expõe; no Instagram, a regra comum. */
export const viewsReason = (platform: 'instagram' | 'linkedin'): NullReason =>
  platform === 'linkedin' ? 'not_exposed_by_platform' : 'not_provided'

/** Engajamento do LinkedIn: curtidas + 2 × comentários + 3 × compartilhamentos (nulo só se os três forem nulos, como `post_score_metric`). */
export const engagementOf = (likes: number | null, comments: number | null, shares: number | null): number | null =>
  likes === null && comments === null && shares === null ? null : (likes ?? 0) + 2 * (comments ?? 0) + 3 * (shares ?? 0)

/** numeric/bigint do Postgres chegam como texto: número ou nulo. */
export const toNumber = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

// ---------------------------------------------------------------------------
// Paginação
// ---------------------------------------------------------------------------

/** Lista: `limit` padrão 20, máximo 50. */
export const limitArg = z
  .number()
  .int()
  .min(1)
  .max(50)
  .optional()
  .describe('Quantos itens devolver (padrão 20, máximo 50).')

export const cursorArg = z
  .string()
  .min(1)
  .optional()
  .describe('`next_cursor` da página anterior, para continuar a lista. Use com os mesmos filtros e `sort`.')

/** `timestamptz::text` do Postgres (ou `-infinity`): é o que cabe na chave de um cursor keyset. */
export const CURSOR_TIME = /^(-infinity|\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:?\d{2})?|Z)?)$/

/** Cursor opaco: base64url do JSON da chave de ordenação (keyset). */
export function encodeCursor(value: Record<string, string>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

/** Lê um cursor de `encodeCursor`; qualquer coisa fora disso → `invalid_body`. */
export function decodeCursor(cursor: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.values(value).every((v) => typeof v === 'string')
    ) {
      return value as Record<string, string>
    }
  } catch {
    // cai no erro abaixo
  }
  throw new ActionError('invalid_body', 'cursor inválido: use o `next_cursor` devolvido pela própria tool')
}

// ---------------------------------------------------------------------------
// Textos das tools de ação
// ---------------------------------------------------------------------------

/** Fim do texto de toda ação que dispara coleta. */
export const FOLLOW_JOB = 'use `get_job` com `wait_seconds: 60` para acompanhar'

/** "Job <id> na fila; use `get_job` …": a última frase do texto de uma ação de coleta. */
export const jobQueuedLine = (jobId: string) => `Job ${jobId} na fila; ${FOLLOW_JOB}`

/** Frase final da descrição das tools destrutivas. */
/** D: tools que publicam na rede da pessoa. */
export const CONFIRM_PUBLISH =
  'Publica na rede social da pessoa, em nome dela e à vista de todos: antes de chamar, mostre rede, conta, formato, legenda, mídia e horário e só chame depois que ela confirmar na conversa.'

export const CONFIRM_FIRST =
  'Destrutiva e sem desfazer: antes de chamar, confirme com o usuário na conversa o que vai ser apagado.'
