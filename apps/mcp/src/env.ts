import type { GeminiOptions } from '@repo/integrations'
import { z } from 'zod'

/**
 * Ambiente do servidor MCP. `MCP_PUBLIC_URL` é a URL pública do serviço (sem
 * `/mcp`): entra no `resource` do metadata OAuth e no `WWW-Authenticate`.
 * O MCP só enfileira (os workers rodam no `apps/api`); o Gemini é opcional e
 * serve só ao embedding da busca semântica (sem ele, `not_configured`).
 * `DATABASE_URL`: na Vercel, o transaction pooler (6543), porque o session (5432)
 * aceita só 15 clientes e cada instância da função segura os seus até ser
 * recolhida; o MCP só enfileira (sem LISTEN nem lock de sessão) e o `withUser`
 * usa `set_config` local da transação. Local, o session ou a conexão direta.
 * Em produção (`NODE_ENV=production`) o `MCP_PUBLIC_URL` é obrigatório: o padrão
 * localhost no metadata OAuth quebraria o login de qualquer cliente.
 * `MCP_ALLOWED_HOSTS` acrescenta valores de `Host` aceitos (`host[:porta]`,
 * separados por vírgula), ex.: um domínio extra apontando para o mesmo serviço.
 * `WEB_PUBLIC_URL` (H) é a URL do app web, para o link do editor de carrossel; também
 * obrigatória em produção.
 */
const DEFAULT_PUBLIC_URL = 'http://localhost:8788'
const DEFAULT_WEB_URL = 'http://localhost:3100'

export const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    NODE_ENV: z.string().optional(),
    MCP_PUBLIC_URL: z
      .url()
      .optional()
      .transform((u) => u?.replace(/\/+$/, '')),
    MCP_ALLOWED_HOSTS: z
      .string()
      .optional()
      .transform((v) =>
        (v ?? '')
          .split(',')
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean),
      ),
    /** H — URL pública do app web (sem barra no fim): monta o link do editor de carrossel. */
    WEB_PUBLIC_URL: z
      .url()
      .optional()
      .transform((u) => u?.replace(/\/+$/, '')),
    PORT: z.coerce.number().int().positive().default(8788),
    DB_POOL_MAX: z.coerce.number().int().positive().default(5),
    BOSS_POOL_MAX: z.coerce.number().int().positive().default(2),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL_ANALYSIS: z.string().optional(),
    GEMINI_MODEL_EMBEDDING: z.string().optional(),
    /** Só liga o `set_canvas_image` por prompt (o MCP não gera nada: o worker da api gera). */
    GEMINI_MODEL_IMAGE: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.MCP_PUBLIC_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['MCP_PUBLIC_URL'],
        message: 'obrigatório em produção: a URL pública do serviço, sem /mcp',
      })
    }
    // H: o `editor_url` que o MCP devolve; o padrão localhost mandaria a pessoa para lugar nenhum.
    if (env.NODE_ENV === 'production' && !env.WEB_PUBLIC_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['WEB_PUBLIC_URL'],
        message: 'obrigatório em produção: a URL pública do app web (o link do editor de carrossel)',
      })
    }
  })
  .transform(({ MCP_PUBLIC_URL, WEB_PUBLIC_URL, ...env }) => ({
    ...env,
    MCP_PUBLIC_URL: MCP_PUBLIC_URL ?? DEFAULT_PUBLIC_URL,
    WEB_PUBLIC_URL: WEB_PUBLIC_URL ?? DEFAULT_WEB_URL,
  }))

export type Env = z.infer<typeof envSchema>

/** Opções do Gemini quando há chave e modelo de embedding (vazio conta como ausente). */
export function geminiOptions(env: Env): GeminiOptions | undefined {
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL_EMBEDDING) return undefined
  return {
    apiKey: env.GEMINI_API_KEY,
    models: { analysis: env.GEMINI_MODEL_ANALYSIS ?? '', embedding: env.GEMINI_MODEL_EMBEDDING },
  }
}

/** Gerar imagem do Canva: chave do Gemini e modelo de imagem presentes (vazio conta como ausente). */
export function imageGenerationEnabled(env: Env): boolean {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL_IMAGE)
}

/**
 * Opções do postgres.js: no transaction pooler (porta 6543) a conexão muda a
 * cada transação, então nada de prepared statements nomeados.
 */
export function sqlOptions(url: string, max: number): { max: number; prepare?: false } {
  return new URL(url).port === '6543' ? { max, prepare: false } : { max }
}
