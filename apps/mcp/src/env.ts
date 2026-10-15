import type { GeminiOptions } from '@repo/integrations'
import { z } from 'zod'

/**
 * Ambiente do servidor MCP. `MCP_PUBLIC_URL` é a URL pública do serviço (sem
 * `/mcp`): entra no `resource` do metadata OAuth e no `WWW-Authenticate`.
 * O MCP só enfileira (os workers rodam no `apps/api`); o Gemini é opcional e
 * serve só ao embedding da busca semântica (sem ele, `not_configured`).
 * `DATABASE_URL` segue a regra da api: session pooler (5432) ou conexão direta.
 */
export const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  MCP_PUBLIC_URL: z
    .url()
    .default('http://localhost:8788')
    .transform((u) => u.replace(/\/+$/, '')),
  PORT: z.coerce.number().int().positive().default(8788),
  DB_POOL_MAX: z.coerce.number().int().positive().default(5),
  BOSS_POOL_MAX: z.coerce.number().int().positive().default(2),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL_ANALYSIS: z.string().optional(),
  GEMINI_MODEL_EMBEDDING: z.string().optional(),
})

export type Env = z.infer<typeof envSchema>

/** Opções do Gemini quando há chave e modelo de embedding (vazio conta como ausente). */
export function geminiOptions(env: Env): GeminiOptions | undefined {
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL_EMBEDDING) return undefined
  return {
    apiKey: env.GEMINI_API_KEY,
    models: { analysis: env.GEMINI_MODEL_ANALYSIS ?? '', embedding: env.GEMINI_MODEL_EMBEDDING },
  }
}
