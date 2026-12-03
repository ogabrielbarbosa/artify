// Canva no processo principal: lê pelo Supabase (com o JWT da pessoa, sempre filtrando pela company),
// age pela api (`api.js`) e escuta a `card_activity` do card aberto pelo Realtime. As imagens são
// desenhadas pela própria interface numa janela escondida (`export.js`) e sobem para a mídia do card.
'use strict'

const { nativeImage } = require('electron')
const config = require('./config.json')
const { createApi } = require('./api')
const { cutout } = require('./cutout')

const PHOTO_TTL = 3600
const LIST_COLUMNS = 'id, title, platform, format, status, publish_status, updated_at, canvas, canvas_export'

function createCanva(account) {
  const api = createApi({ baseUrl: config.apiUrl, getToken: account.token })
  const sb = () => account.client()
  const cid = () => account.companyId()

  async function signed(bucket, paths) {
    if (!paths.length) return new Map()
    const { data, error } = await sb().storage.from(bucket).createSignedUrls(paths, PHOTO_TTL)
    if (error) throw new Error(error.message)
    return new Map((data || []).map((s) => [s.path, s.signedUrl]))
  }

  // Tira o fundo de verdade (ver `cutout` abaixo, que junta pedidos iguais em andamento).
  async function cutoutNow(photoId) {
    const { data: row, error } = await sb().from('carousel_photo').select('id, path').eq('company_id', cid()).eq('id', photoId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!row) throw new Error('Essa imagem não está mais na biblioteca.')
    const url = (await signed('carousel-photos', [row.path])).get(row.path)
    if (!url) throw new Error('Não consegui baixar a imagem para tirar o fundo.')
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Não consegui baixar a imagem para tirar o fundo (${res.status}).`)
    const r = await cutout(Buffer.from(await res.arrayBuffer()))
    if (!r.ok) return { reason: r.reason }
    return { photoId: await self.uploadPhoto({ bytes: r.png, png: true, cutoutOf: photoId }) }
  }

  const cutting = new Map() // photoId → Promise do recorte em andamento
  const self = {
    /** Carrosséis e documentos da pipeline, com o doc do Canva (para a miniatura). */
    async list() {
      const { data, error } = await sb()
        .from('pipeline_card')
        .select(LIST_COLUMNS)
        .eq('company_id', cid())
        .in('format', ['carousel', 'document'])
        .order('updated_at', { ascending: false })
      if (error) throw new Error(error.message)
      return (data || []).filter((c) => (c.platform === 'instagram' && c.format === 'carousel') || (c.platform === 'linkedin' && c.format === 'document'))
    },
    get: (cardId) => api.request('GET', `/v1/pipeline/${encodeURIComponent(cardId)}/canvas`),
    create: (cardId, opts = {}) => api.request('POST', `/v1/pipeline/${encodeURIComponent(cardId)}/canvas`, opts),
    ops: (cardId, ops, baseRev) => api.request('PATCH', `/v1/pipeline/${encodeURIComponent(cardId)}/canvas`, { ops, ...(Number.isInteger(baseRev) ? { baseRev } : {}) }),
    styles: async () => (await api.request('GET', '/v1/canvas-styles')).styles,
    saveStyle: (name, fromCardId) => api.request('POST', '/v1/canvas-styles', { name, fromCardId }),
    deleteStyle: (id) => api.request('DELETE', `/v1/canvas-styles/${encodeURIComponent(id)}`),
    enable: () => api.request('POST', '/v1/canvas/enable'),

    /** Card novo de ideia (carrossel do Instagram ou documento do LinkedIn), já com o Canva. */
    async newCard({ title, platform = 'instagram', style, ratio }) {
      const format = platform === 'linkedin' ? 'document' : 'carousel'
      const { card } = await api.request('POST', '/v1/pipeline', { title: String(title || 'Novo carrossel').slice(0, 200), platform, format, status: 'idea' })
      await api.request('POST', `/v1/pipeline/${card.id}/canvas`, { ...(style ? { style } : {}), ...(ratio ? { ratio } : {}) })
      return card.id
    },

    /** Fotos da pessoa (biblioteca do carrossel), com URL assinada. */
    async photos() {
      const { data, error } = await sb()
        .from('carousel_photo')
        .select('id, path, width, height, mime, cutout_of')
        .eq('company_id', cid())
        .eq('ready', true)
        .order('created_at', { ascending: false })
      if (error) throw new Error(error.message)
      const urls = await signed('carousel-photos', (data || []).map((r) => r.path))
      return (data || [])
        .filter((r) => urls.get(r.path))
        .map((r) => ({ id: r.id, width: r.width, height: r.height, mime: r.mime || 'image/jpeg', cutout_of: r.cutout_of || null, url: urls.get(r.path) }))
    },

    /**
     * Sobe uma imagem na biblioteca: como JPEG (qualquer formato que o Mac abre) ou, com `png`, como PNG
     * (o recorte, que precisa da transparência). `cutoutOf`: a foto original de que este é o recorte.
     */
    async uploadPhoto({ bytes, png = false, cutoutOf }) {
      let img = nativeImage.createFromBuffer(Buffer.from(bytes))
      if (img.isEmpty()) throw new Error('Não consegui abrir essa imagem. Use JPEG, PNG ou HEIC.')
      const { width } = img.getSize()
      if (width > 2160) img = img.resize({ width: 2160, quality: 'best' })
      let data
      if (png) {
        data = width > 2160 ? img.toPNG() : Buffer.from(bytes)
        if (data.length > 10 * 1024 * 1024) data = img.resize({ width: 1600, quality: 'best' }).toPNG()
        if (data.length > 10 * 1024 * 1024) throw new Error('O recorte ficou grande demais (mais de 10 MB).')
      } else {
        data = img.toJPEG(88)
        if (data.length > 5 * 1024 * 1024) data = img.resize({ width: 1600, quality: 'best' }).toJPEG(80)
      }
      const mime = png ? 'image/png' : 'image/jpeg'
      const size = nativeImage.createFromBuffer(data).getSize()
      const { photoId, uploadUrl } = await api.request('POST', '/v1/carousel-photos', {
        bytes: data.length,
        width: size.width,
        height: size.height,
        ...(png ? { mime } : {}),
        ...(cutoutOf ? { cutoutOf } : {}),
      })
      const r = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': mime, 'x-upsert': 'false' }, body: data })
      if (!r.ok) throw new Error(`Falha ao enviar a imagem (${r.status}).`)
      await api.request('POST', `/v1/carousel-photos/${photoId}/complete`)
      return photoId
    },

    /**
     * Tira o fundo de uma foto da biblioteca no Mac (Vision): baixa a original, recorta e sobe o PNG
     * ligado a ela (`cutoutOf`). `{ photoId }` do recorte, ou `{ reason }` (`no_subject`,
     * `unsupported_os`, `failed`) quando não deu.
     */
    cutout(photoId) {
      // o mesmo recorte pedido duas vezes ao mesmo tempo (dois elementos, duas janelas) roda uma vez só
      if (!cutting.has(photoId)) cutting.set(photoId, cutoutNow(photoId).finally(() => cutting.delete(photoId)))
      return cutting.get(photoId)
    },

    /** Foto, nome, @ e selo da conta própria da rede (o elemento "perfil"). */
    async brand(platform) {
      const { data } = await sb()
        .from('account')
        .select('display_name, handle, avatar_path, is_verified')
        .eq('company_id', cid())
        .eq('kind', 'own')
        .eq('platform', platform)
        .limit(1)
        .maybeSingle()
      const base = config.supabaseUrl.replace(/\/+$/, '')
      return {
        name: (data && data.display_name && data.display_name.trim()) || (data && data.handle) || 'Seu nome',
        handle: (data && data.handle) || 'seu.perfil',
        avatar: data && data.avatar_path ? `${base}/storage/v1/object/public/avatars/${data.avatar_path}` : null,
        verified: !!(data && data.is_verified),
      }
    },

    /**
     * Troca a mídia do card pelas imagens novas (ou pelo PDF) e grava a exportação. Ordem: marca o começo
     * (o card deixa de ter exportação válida), apaga as mídias antigas (o documento do LinkedIn aceita um
     * PDF só, e o carrossel no máximo 20 arquivos), sobe as novas e só então grava o hash.
     */
    async replaceMedia(cardId, files, { hash }) {
      const id = encodeURIComponent(cardId)
      await api.request('POST', `/v1/pipeline/${id}/canvas/export/start`)
      const { data: old, error } = await sb().from('card_media').select('id').eq('company_id', cid()).eq('card_id', cardId)
      if (error) throw new Error(error.message)
      for (const m of old || []) await api.request('DELETE', `/v1/pipeline/${id}/media/${m.id}`)
      const made = []
      for (const f of files) {
        const { media, upload } = await api.request('POST', `/v1/pipeline/${id}/media`, { kind: f.kind, mime: f.mime, bytes: f.data.length, ...(f.width ? { width: f.width, height: f.height } : {}) })
        const r = await fetch(upload.url, { method: 'PUT', headers: { 'content-type': f.mime, 'x-upsert': 'false' }, body: f.data })
        if (!r.ok) throw new Error(`Falha ao enviar a imagem (${r.status}).`)
        await api.request('POST', `/v1/pipeline/${id}/media/${media.id}/complete`)
        made.push(media.id)
      }
      if (made.length > 1) await api.request('PATCH', `/v1/pipeline/${id}/media/order`, { mediaIds: made })
      return api.request('POST', `/v1/pipeline/${id}/canvas/export`, { hash, count: made.length })
    },

    /** Escuta o que o assistente (ou o site) muda no card; devolve a função de parar. */
    watch(cardId, onActivity) {
      const ch = sb()
        .channel(`canva-${cardId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'card_activity', filter: `card_id=eq.${cardId}` }, (p) => onActivity(p.new))
        .subscribe()
      return () => sb().removeChannel(ch)
    },
  }
  return self
}

module.exports = { createCanva }
