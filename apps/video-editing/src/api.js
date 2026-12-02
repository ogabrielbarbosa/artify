// Cliente da api do artify (ações): JWT da sessão, `x-client: desktop` (vira `origin_detail`) e erros
// em português. Leitura simples vai pelo Supabase (account.js); tudo que muda algo passa por aqui.
'use strict'

const MESSAGES = {
  401: 'Sua sessão expirou. Entre de novo.',
  403: 'Sua conta não tem acesso a isso.',
  404: 'Não achei esse conteúdo (pode ter sido apagado).',
  429: 'Muitas ações seguidas. Espere um pouco e tente de novo.',
}

/** `createApi({ baseUrl, getToken, fetch })` → `{ request(method, path, body?) }`. */
function createApi({ baseUrl, getToken, fetch = globalThis.fetch }) {
  async function request(method, path, body) {
    const token = await getToken()
    if (!token) {
      const e = new Error(MESSAGES[401])
      e.status = 401
      throw e
    }
    const headers = { authorization: `Bearer ${token}`, 'x-client': 'desktop' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    let r
    try {
      r = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) })
    } catch {
      const e = new Error('Sem conexão com o artify. Confira a internet.')
      e.code = 'offline'
      throw e
    }
    if (r.status === 204) return null
    let data = null
    try {
      data = await r.json()
    } catch {}
    if (!r.ok && r.status === 404 && !data?.error) {
      // a rota não existe: o app está mais novo que o servidor
      const e = new Error('O servidor do artify ainda não tem essa função. Ela chega quando o servidor for atualizado.')
      e.status = 404
      e.code = 'not_deployed'
      throw e
    }
    if (!r.ok) {
      const e = new Error(MESSAGES[r.status] && r.status !== 404 ? MESSAGES[r.status] : data?.detail || MESSAGES[r.status] || `O artify respondeu ${r.status}.`)
      e.status = r.status
      e.code = data?.error ?? null
      throw e
    }
    return data
  }
  return { request }
}

module.exports = { createApi }
