import type { GeminiOptions } from '@repo/integrations'
import { DOWNLOAD_MAX_BYTES } from '@repo/jobs'
import { z } from 'zod'

const WORKER_KEYS = [
  'APIFY_TOKEN',
  'GEMINI_API_KEY',
  'GEMINI_MODEL_ANALYSIS',
  'GEMINI_MODEL_EMBEDDING',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const

/**
 * `ENABLE_WORKERS` (padrão `true`) liga os workers e as rotinas diárias; só
 * então as chaves do Apify, do Gemini e a service role (fotos de perfil no
 * Storage) são obrigatórias. Sem workers a api
 * ainda enfileira (o pg-boss sobe só para enviar).
 *
 * Orçamento de conexões por instância: `DB_POOL_MAX` (postgres.js da api e dos
 * workers) + `BOSS_POOL_MAX` (pool do pg-boss). `DATABASE_URL` tem de ser o
 * session pooler do Supabase (porta 5432) ou conexão direta: o pg-boss depende
 * de LISTEN/NOTIFY e advisory locks, que o transaction pooler (6543) não mantém.
 */
export const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    PORT: z.coerce.number().int().positive().default(8787),
    ENABLE_WORKERS: z.stringbool().default(true),
    /** Pausa toda busca de conteúdo (Apify, pesquisa do dia, comentários e métricas oficiais), automática ou manual. */
    COLLECTION_PAUSED: z.stringbool().default(false),
    APIFY_TOKEN: z.string().optional(),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL_ANALYSIS: z.string().optional(),
    GEMINI_MODEL_EMBEDDING: z.string().optional(),
    /** Opcional: modelo que gera imagem (Canva). Sem ele, pedir imagem por `prompt` responde `not_configured`. */
    GEMINI_MODEL_IMAGE: z.string().optional(),
    /** Só os workers usam: sobem a foto de perfil no bucket `avatars`. Nunca vai para o web nem para o MCP. */
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    DB_POOL_MAX: z.coerce.number().int().positive().default(5),
    BOSS_POOL_MAX: z.coerce.number().int().positive().default(4),
    /** Teto do download de mídia para análise; acima disso o post fica `failed` (HTTP 413). */
    DOWNLOAD_MAX_BYTES: z.coerce.number().int().positive().default(DOWNLOAD_MAX_BYTES),
    /** Origens do app web liberadas no CORS de `/v1/*`, separadas por vírgula (produção, previews). */
    WEB_ORIGIN: z
      .string()
      .default('http://localhost:3000')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string()).min(1)),
    /** Origens da extensão do navegador (`chrome-extension://<id>`) liberadas no CORS de `/v1/*`; padrão nenhuma. */
    EXTENSION_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    /** H — URL pública do app web (sem barra no fim): monta o link do editor de carrossel. */
    WEB_PUBLIC_URL: z
      .url()
      .default('http://localhost:3100')
      .transform((u) => u.replace(/\/+$/, '')),
    // D — conexão oficial e publicação (todas opcionais: sem elas as conexões respondem 503 not_configured)
    /** Instagram app ID / secret do produto "Instagram API with Instagram Login" (não os do Facebook). */
    META_APP_ID: z.string().optional(),
    META_APP_SECRET: z.string().optional(),
    /** `https://<api>/v1/connections/instagram/callback`; a origem dele também monta o `authorizeUrl`. */
    META_REDIRECT_URI: z.url().optional(),
    LINKEDIN_CLIENT_ID: z.string().optional(),
    LINKEDIN_CLIENT_SECRET: z.string().optional(),
    LINKEDIN_REDIRECT_URI: z.url().optional(),
    /** 32 bytes em base64 (AES-256-GCM dos tokens); outro tamanho derruba a subida. */
    CONNECTION_ENCRYPTION_KEY: z.string().optional(),
    /** Só durante a rotação da chave. */
    CONNECTION_ENCRYPTION_KEY_PREVIOUS: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    for (const key of ['CONNECTION_ENCRYPTION_KEY', 'CONNECTION_ENCRYPTION_KEY_PREVIOUS'] as const) {
      const v = env[key]
      if (v && Buffer.from(v.trim(), 'base64').length !== 32) {
        ctx.addIssue({ code: 'custom', path: [key], message: `${key} precisa de 32 bytes em base64 (openssl rand -base64 32)` })
      }
    }
    if (!env.ENABLE_WORKERS) return
    for (const key of WORKER_KEYS) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} é obrigatório com ENABLE_WORKERS=true` })
    }
  })

export type Env = z.infer<typeof envSchema>

/**
 * Opções do Gemini quando há chave e modelo de embedding ou de imagem (vazio conta como
 * ausente), com ou sem workers: a busca semântica da api só precisa do
 * embedding. Sem eles, `undefined` (a busca responde `not_configured`).
 */
export function geminiOptions(env: Env): GeminiOptions | undefined {
  if (!env.GEMINI_API_KEY || !(env.GEMINI_MODEL_EMBEDDING || env.GEMINI_MODEL_IMAGE)) return undefined
  return {
    apiKey: env.GEMINI_API_KEY,
    models: {
      analysis: env.GEMINI_MODEL_ANALYSIS ?? '',
      embedding: env.GEMINI_MODEL_EMBEDDING ?? '',
      ...(env.GEMINI_MODEL_IMAGE ? { image: env.GEMINI_MODEL_IMAGE } : {}),
    },
  }
}

/** Gerar imagem do Canva: chave do Gemini e modelo de imagem presentes (vazio conta como ausente). */
export function imageGenerationEnabled(env: Env): boolean {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL_IMAGE)
}

/** Uma rede está configurada quando as três variáveis dela **e** a chave de cifra existem. */
export function connectionsConfigured(env: Env): { instagram: boolean; linkedin: boolean } {
  const key = Boolean(env.CONNECTION_ENCRYPTION_KEY)
  return {
    instagram: key && Boolean(env.META_APP_ID && env.META_APP_SECRET && env.META_REDIRECT_URI),
    linkedin: key && Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET && env.LINKEDIN_REDIRECT_URI),
  }
}
