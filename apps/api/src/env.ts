import { z } from 'zod'

const WORKER_KEYS = ['APIFY_TOKEN', 'GEMINI_API_KEY', 'GEMINI_MODEL_ANALYSIS', 'GEMINI_MODEL_EMBEDDING'] as const

/**
 * `ENABLE_WORKERS` (padrão `true`) liga os workers e as rotinas diárias; só
 * então as chaves do Apify e do Gemini são obrigatórias. Sem workers a api
 * ainda enfileira (o pg-boss sobe só para enviar).
 */
export const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    PORT: z.coerce.number().int().positive().default(8787),
    ENABLE_WORKERS: z.stringbool().default(true),
    APIFY_TOKEN: z.string().optional(),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL_ANALYSIS: z.string().optional(),
    GEMINI_MODEL_EMBEDDING: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (!env.ENABLE_WORKERS) return
    for (const key of WORKER_KEYS) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} é obrigatório com ENABLE_WORKERS=true` })
    }
  })

export type Env = z.infer<typeof envSchema>
