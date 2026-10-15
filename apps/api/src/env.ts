import { z } from 'zod'

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(8787),
})

export type Env = z.infer<typeof envSchema>
