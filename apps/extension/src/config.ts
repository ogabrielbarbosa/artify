/** Endereços do autor.ai embutidos no build (`WXT_*` no ambiente do `wxt build`/`wxt zip`); padrão = dev local. */
const trim = (v: string | undefined, fallback: string) => (v || fallback).replace(/\/+$/, '')

export const API_URL = trim(import.meta.env.WXT_API_URL, 'http://localhost:8787')
export const WEB_URL = trim(import.meta.env.WXT_WEB_URL, 'http://localhost:3100')
export const SUPABASE_URL = trim(import.meta.env.WXT_SUPABASE_URL, 'http://127.0.0.1:55321')
export const SUPABASE_ANON_KEY: string = import.meta.env.WXT_SUPABASE_ANON_KEY ?? ''
