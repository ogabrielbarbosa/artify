import { z } from 'zod'
import { ActionError, type ActionDeps } from '../actions/deps.js'
import { ContextError, type RequestContext } from '../context.js'
import { resolveToolCompany } from './company.js'
import { checkCollectRate } from './rate-limit.js'
import { toolErrorMessage, type ToolErrorCode } from './format.js'

/** Quem chama a tool: vem do token (usuário e cliente OAuth) e do perfil. */
export type ToolContext = {
  deps: ActionDeps
  userId: string
  isPlatformAdmin: boolean
  clientName: string | null
  clientId: string
}

export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean }

/**
 * Uma tool do MCP: nome em inglês `snake_case`, descrição em português dizendo
 * quando usar, schemas Zod de entrada e saída. O `company?` entra sozinho na
 * entrada (`toolInputSchema`). O handler recebe o `RequestContext` já resolvido
 * e devolve o resumo em texto e o dado que o `output` valida.
 */
export type ToolDef<I extends z.ZodType, O extends z.ZodType> = {
  name: string
  title: string
  description: string
  input: I
  output: O
  annotations: ToolAnnotations
  /** Só aparece no `tools/list` de quem é `is_platform_admin`. */
  adminOnly?: boolean
  /** Dispara coleta (conta no limite por minuto). */
  collects?: boolean
  handler(ctx: RequestContext, args: z.infer<I>, tc: ToolContext): Promise<{ summary: string; data: z.infer<O> }>
}

export type ToolResult = {
  content: [{ type: 'text'; text: string }]
  structuredContent: Record<string, unknown>
  isError?: boolean
}

/** `company?` de toda tool: id, nome da company ou @ da conta própria. */
export const companyArg = z
  .string()
  .min(1)
  .optional()
  .describe('Company onde agir: id, nome ou @ da conta própria. Só precisa quando você tem acesso a mais de uma.')

/** Entrada que a tool publica e valida: a do `def` com o `company?` acrescentado. */
export function toolInputSchema(def: ToolDef<any, any>): z.ZodType {
  return def.input instanceof z.ZodObject ? def.input.extend({ company: companyArg }) : def.input
}

/**
 * Rótulo do cliente para `origin_detail`: contém "chatgpt"/"openai" → `ChatGPT`;
 * contém "claude" → `Claude`; senão o nome recebido; sem nome → o `client_id`.
 */
export function clientLabel(name: string | null | undefined, clientId: string): string {
  const n = name?.trim()
  if (!n) return clientId
  const lower = n.toLowerCase()
  if (lower.includes('chatgpt') || lower.includes('openai')) return 'ChatGPT'
  if (lower.includes('claude')) return 'Claude'
  return n
}

const zodPath = (err: z.ZodError) =>
  err.issues.map((i) => `${i.path.length ? i.path.join('.') : '(raiz)'}: ${i.message}`).join('; ')

function errorResult(code: ToolErrorCode, detail?: string, extra?: Record<string, unknown>): ToolResult {
  let text = toolErrorMessage(code, detail)
  const options = extra?.options
  if (code === 'company_required' && Array.isArray(options) && options.length) {
    const list = (options as { id: string; name: string; own_handle: string | null }[])
      .map((o) => `- ${o.name}${o.own_handle ? ` (@${o.own_handle})` : ''}: ${o.id}`)
      .join('\n')
    text = `${text}\nOpções:\n${list}`
  }
  return {
    content: [{ type: 'text', text }],
    // Só `options` vem do erro; nada nele sobrescreve `code`/`message`.
    structuredContent: {
      code,
      message: toolErrorMessage(code),
      ...(detail ? { detail } : {}),
      ...(options !== undefined ? { options } : {}),
    },
    isError: true,
  }
}

/**
 * Pipeline de toda tool: valida os argumentos (`invalid_body`), resolve a
 * company (`RequestContext` com origem `mcp`), chama o handler e valida a saída
 * contra o `output`. `ActionError`/`ContextError` viram resultado com
 * `isError: true` e `structuredContent: { code, message, detail? }`; erro
 * inesperado vira `internal` (a mensagem crua vai só para o log).
 * Devolve também `companyId` e `errorCode` para a auditoria.
 */
export async function runTool(
  def: ToolDef<any, any>,
  rawArgs: unknown,
  tc: ToolContext,
): Promise<ToolResult & { companyId: string | null; errorCode: string | null }> {
  let companyId: string | null = null
  const fail = (code: ToolErrorCode, detail?: string, extra?: Record<string, unknown>) => ({
    ...errorResult(code, detail, extra),
    companyId,
    errorCode: code,
  })

  const parsed = toolInputSchema(def).safeParse(rawArgs ?? {})
  if (!parsed.success) return fail('invalid_body', zodPath(parsed.error))
  const { company, ...args } = parsed.data as { company?: string } & Record<string, unknown>

  try {
    const ctx = await resolveToolCompany(tc.deps.sql, {
      userId: tc.userId,
      isPlatformAdmin: tc.isPlatformAdmin,
      ...(company !== undefined ? { company } : {}),
      action: `mcp ${def.name}`,
      originDetail: clientLabel(tc.clientName, tc.clientId),
    })
    companyId = ctx.companyId
    if (def.collects) await checkCollectRate(tc.deps.sql, ctx)

    const { summary, data } = await def.handler(ctx, args, tc)
    const out = def.output.safeParse(data)
    if (!out.success) {
      console.error(`tool ${def.name}: saída fora do outputSchema`, zodPath(out.error))
      return fail('internal')
    }
    return {
      content: [{ type: 'text', text: summary }],
      structuredContent: out.data as Record<string, unknown>,
      companyId,
      errorCode: null,
    }
  } catch (err) {
    if (err instanceof ActionError) return fail(err.code, err.detail, err.data)
    if (err instanceof ContextError) return fail(err.code === 'company_required' ? 'company_required' : 'forbidden')
    console.error(`tool ${def.name} falhou`, err)
    return fail('internal')
  }
}
