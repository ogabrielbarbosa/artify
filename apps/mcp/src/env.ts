import type { GeminiOptions } from '@repo/integrations'
import { z } from 'zod'

/**
 * Ambiente do servidor MCP. `MCP_PUBLIC_URL` é a URL pública do serviço (sem
 * `/mcp`): entra no `resource` do metadata OAuth e no `WWW-Authenticate`.
 * O MCP só enfileira (os workers rodam no `apps/api`); o Gemini é opcional e
 * serve só ao embedding da busca semântica (sem ele, `not_configured`).
 * `DATABASE_URL` segue a regra da api: session pooler (5432) ou conexão direta.
 * Em produção (`NODE_ENV=production`) o `MCP_PUBLIC_URL` é obrigatório: o padrão
 * localhost no metadata OAuth quebraria o login de qualquer cliente.
 * `MCP_ALLOWED_HOSTS` acrescenta valores de `Host` aceitos (`host[:porta]`,
 * separados por vírgula), ex.: um domínio extra apontando para o mesmo serviço.
 */
const DEFAULT_PUBLIC_URL = 'http://localhost:8788'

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
      .default('http://localhost:3100')
      .transform((u) => u.replace(/\/+$/, '')),
    PORT: z.coerce.number().int().positive().default(8788),
    DB_POOL_MAX: z.coerce.number().int().positive().default(5),
    BOSS_POOL_MAX: z.coerce.number().int().positive().default(2),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL_ANALYSIS: z.string().optional(),
    GEMINI_MODEL_EMBEDDING: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.MCP_PUBLIC_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['MCP_PUBLIC_URL'],
        message: 'obrigatório em produção: a URL pública do serviço, sem /mcp',
      })
    }
  })
  .transform(({ MCP_PUBLIC_URL, ...env }) => ({ ...env, MCP_PUBLIC_URL: MCP_PUBLIC_URL ?? DEFAULT_PUBLIC_URL }))

export type Env = z.infer<typeof envSchema>

/** Opções do Gemini quando há chave e modelo de embedding (vazio conta como ausente). */
export function geminiOptions(env: Env): GeminiOptions | undefined {
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL_EMBEDDING) return undefined
  return {
    apiKey: env.GEMINI_API_KEY,
    models: { analysis: env.GEMINI_MODEL_ANALYSIS ?? '', embedding: env.GEMINI_MODEL_EMBEDDING },
  }
}
