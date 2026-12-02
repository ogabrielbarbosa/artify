// Conta do artify no app de desktop: login (e-mail e senha, o mesmo do site), sessão guardada com a
// criptografia do Mac (safeStorage) e leitura da pipeline direto do Supabase com o JWT da pessoa —
// igual ao site: leitura pelo Supabase, ação pela API. A RLS é teto, não filtro: toda consulta filtra
// pela company da pessoa (`company_id`), que vem do `GET /v1/me`.
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { app, safeStorage } = require('electron')
const { createClient } = require('@supabase/supabase-js')
const config = require('./config.json')

const sessionFile = () => path.join(app.getPath('userData'), 'sessao.bin')

// Armazenamento do supabase-js: um arquivo cifrado pelo Keychain do Mac.
const memory = new Map()
function loadStore() {
  try {
    const raw = fs.readFileSync(sessionFile())
    const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : null
    if (text) for (const [k, v] of Object.entries(JSON.parse(text))) memory.set(k, v)
  } catch {}
}
function saveStore() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return // sem Keychain: a sessão fica só na memória
    const text = JSON.stringify(Object.fromEntries(memory))
    fs.writeFileSync(sessionFile(), safeStorage.encryptString(text), { mode: 0o600 })
  } catch {}
}
const storage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, v); saveStore() },
  removeItem: (k) => { memory.delete(k); saveStore() },
}

let supabase = null
let me = null // corpo do GET /v1/me
function client() {
  if (!supabase) {
    loadStore()
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'artify-desktop-auth' },
    })
  }
  return supabase
}

async function api(route, token) {
  const r = await fetch(config.apiUrl + route, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) })
  if (!r.ok) {
    const e = new Error(r.status === 401 ? 'Sua sessão expirou. Entre de novo.' : `A API respondeu ${r.status}.`)
    e.status = r.status
    throw e
  }
  return r.json()
}

function publicUser(session, meBody) {
  return {
    email: session.user.email,
    name: meBody?.user?.name || session.user.user_metadata?.name || null,
    company: meBody?.company || null,
    isPlatformAdmin: !!meBody?.user?.isPlatformAdmin,
  }
}

/** Sessão salva (renovada se precisar), ou null. */
async function current() {
  const { data } = await client().auth.getSession()
  const session = data.session
  if (!session) return null
  try {
    me = await api('/v1/me', session.access_token)
  } catch (e) {
    if (e.status === 401) { await logout(); return null }
    if (!me) throw new Error('Não consegui falar com o artify. Confira a internet e tente de novo.')
  }
  return publicUser(session, me)
}

async function login(email, password) {
  const { data, error } = await client().auth.signInWithPassword({ email: String(email || '').trim(), password: String(password || '') })
  if (error) {
    const msg = /invalid login/i.test(error.message) ? 'E-mail ou senha incorretos.'
      : /email not confirmed/i.test(error.message) ? 'Confirme seu e-mail antes de entrar (veja a caixa de entrada).'
        : error.message
    throw new Error(msg)
  }
  me = await api('/v1/me', data.session.access_token)
  return publicUser(data.session, me)
}

async function logout() {
  me = null
  try { await client().auth.signOut({ scope: 'local' }) } catch {}
  memory.clear()
  try { fs.rmSync(sessionFile(), { force: true }) } catch {}
}

function companyId() {
  if (!me?.company?.id) throw new Error('Entre na sua conta primeiro.')
  return me.company.id
}

const CARD_COLUMNS =
  'id, title, format, platform, status, position, source_type, origin, created_at, updated_at, planned_for, ' +
  'publish_status, published_at, published_url, sibling_group_id, ' +
  'source_post:post_with_score!pipeline_card_company_id_source_post_id_fkey(id, thumbnail_url, outlier_tier, ' +
  'account:account!post_company_id_account_id_fkey(handle)), ' +
  'published_post:post_with_score!pipeline_card_company_id_published_post_id_fkey(id, views, likes, comments, outlier_score, outlier_tier, thumbnail_url, url)'

/** Os cards da pipeline da company da pessoa, na ordem do quadro. */
async function board() {
  const { data, error } = await client()
    .from('pipeline_card')
    .select(CARD_COLUMNS)
    .eq('company_id', companyId())
    .order('position', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data || []
}

/** Um card com o conteúdo (roteiro, slides, texto) e a pesquisa. */
async function card(id) {
  const { data, error } = await client()
    .from('pipeline_card')
    .select(`${CARD_COLUMNS}, content, research`)
    .eq('company_id', companyId())
    .eq('id', id)
    .limit(1)
  if (error) throw new Error(error.message)
  return (data || [])[0] || null
}

/** Token da sessão (renovado pelo supabase-js), para a api. */
async function token() {
  const { data } = await client().auth.getSession()
  return data.session?.access_token ?? null
}

module.exports = process.env.ARTIFY_DEMO
  ? { ...require('./demo'), webUrl: config.webUrl }
  : { current, login, logout, board, card, token, client, companyId, webUrl: config.webUrl, apiUrl: config.apiUrl }
