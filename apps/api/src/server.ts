import { serve } from '@hono/node-server'
import { createSql } from '@repo/db'
import { createClient } from '@supabase/supabase-js'
import { createApp } from './app.js'
import { envSchema } from './env.js'

const env = envSchema.parse(process.env)

const sql = createSql(env.DATABASE_URL)
const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
})

const app = createApp({ sql, supabase })

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`api ouvindo em http://localhost:${info.port}`)
})
