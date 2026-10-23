'use client'

import type { MediaKind } from '@repo/db/publishing'
import { apiFetch } from '../api'
import { getSupabaseBrowser } from '../supabase-browser'

export type CardMediaItem = {
  id: string
  kind: MediaKind
  mime: string
  bytes: number
  width: number | null
  height: number | null
  duration_seconds: number | null
  position: number
  status: 'pending' | 'ready'
  path: string
}

export type UploadTicket = { url: string; token: string; path: string; expiresAt: string }

/** O que a seção de mídia precisa: leitura pelo Supabase (JWT), escrita pela api, bytes direto ao Storage. */
export type MediaApi = {
  list(companyId: string, cardId: string): Promise<CardMediaItem[]>
  thumbUrl(path: string): Promise<string | null>
  create(
    cardId: string,
    body: { kind: MediaKind; mime: string; bytes: number; width?: number; height?: number; durationSeconds?: number },
  ): Promise<{ media: { id: string }; upload: UploadTicket }>
  upload(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void): Promise<void>
  complete(cardId: string, mediaId: string): Promise<void>
  remove(cardId: string, mediaId: string): Promise<void>
  reorder(cardId: string, mediaIds: string[]): Promise<void>
}

const THUMB_TTL_SECONDS = 600

/** PUT do arquivo na URL assinada, com progresso (o SDK não expõe progresso do upload). */
function putWithProgress(url: string, file: File, onProgress: (f: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('content-type', file.type)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload HTTP ${xhr.status}`)))
    xhr.onerror = () => reject(new Error('upload falhou'))
    xhr.send(file)
  })
}

export const mediaApi: MediaApi = {
  async list(companyId, cardId) {
    const { data, error } = await getSupabaseBrowser()
      .from('card_media' as never)
      .select('id, kind, mime, bytes, width, height, duration_seconds, position, status, path')
      .eq('company_id', companyId)
      .eq('card_id', cardId)
      .order('position', { ascending: true })
    if (error) throw error
    return (data ?? []) as unknown as CardMediaItem[]
  },
  async thumbUrl(path) {
    const { data } = await getSupabaseBrowser().storage.from('card-media').createSignedUrl(path, THUMB_TTL_SECONDS)
    return data?.signedUrl ?? null
  },
  create: (cardId, body) => apiFetch(`/v1/pipeline/${cardId}/media`, { method: 'POST', json: body }),
  upload: (ticket, file, onProgress) => putWithProgress(ticket.url, file, onProgress),
  complete: async (cardId, mediaId) => void (await apiFetch(`/v1/pipeline/${cardId}/media/${mediaId}/complete`, { method: 'POST' })),
  remove: async (cardId, mediaId) => void (await apiFetch(`/v1/pipeline/${cardId}/media/${mediaId}`, { method: 'DELETE' })),
  reorder: async (cardId, mediaIds) =>
    void (await apiFetch(`/v1/pipeline/${cardId}/media/order`, { method: 'PATCH', json: { mediaIds } })),
}
