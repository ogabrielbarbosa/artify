'use client'

import { ArrowDown, ArrowUp, FileText, ImageIcon, LoaderCircle, Trash2, Upload, Video } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/api'
import type { CardFormat, PlatformName } from '@/lib/labels'
import { prepareMediaFile, type PreparedMedia } from '@/lib/media/prepare'
import { mediaApi, type CardMediaItem, type MediaApi } from '@/lib/queries/card-media'

/** O que cada formato pede, em uma frase. */
export function mediaRuleText(platform: PlatformName, format: CardFormat): string | null {
  if (platform === 'instagram' && format === 'reel') return 'Reel: 1 vídeo mp4 ou mov até 50 MB, 3 s a 15 min; capa JPEG opcional'
  if (platform === 'instagram' && format === 'carousel') return 'Carrossel: 2 a 20 imagens JPEG até 8 MB (PNG vira JPEG)'
  if (format === 'image') return 'Imagem: 1 a 20 imagens JPEG ou PNG até 8 MB'
  if (format === 'video') return 'Vídeo: 1 mp4 até 50 MB (mov vira mp4)'
  if (format === 'document') return 'Documento: 1 PDF até 50 MB'
  return null
}

const ACCEPT: Record<string, string> = {
  reel: 'video/mp4,video/quicktime,image/*',
  carousel: 'image/*',
  image: 'image/jpeg,image/png,image/*',
  video: 'video/mp4,video/quicktime',
  document: 'application/pdf',
}

type Upload = { key: string; name: string; progress: number; error: string | null }

const ICON = { video: Video, image: ImageIcon, document: FileText }

export function MediaSection({
  companyId,
  cardId,
  platform,
  format,
  locked = false,
  api = mediaApi,
  prepare = prepareMediaFile,
  onChange,
}: {
  companyId: string
  cardId: string
  platform: PlatformName
  format: CardFormat
  /** Publicando ou publicado: só mostra. */
  locked?: boolean
  api?: MediaApi
  prepare?: typeof prepareMediaFile
  onChange?: (items: CardMediaItem[]) => void
}) {
  const rule = mediaRuleText(platform, format)
  const [uploads, setUploads] = useState<Upload[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const qc = useQueryClient()
  const key = ['card-media', companyId, cardId] as const
  const list = useQuery({ queryKey: key, queryFn: () => api.list(companyId, cardId), enabled: Boolean(rule) })
  const items = list.data ?? []
  const imagePaths = items.filter((m) => m.status === 'ready' && m.kind === 'image').map((m) => [m.id, m.path] as const)
  const thumbs = useQuery({
    queryKey: ['card-media-thumbs', imagePaths],
    queryFn: async () => Object.fromEntries(await Promise.all(imagePaths.map(async ([id, p]) => [id, await api.thumbUrl(p)] as const))),
    enabled: imagePaths.length > 0,
    // A URL assinada vale 10 min.
    staleTime: 5 * 60_000,
  }).data ?? {}

  // Ref: um `onChange` novo a cada render do pai não dispara nada.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])
  useEffect(() => {
    if (list.data) onChangeRef.current?.(list.data)
  }, [list.data])

  const reload = () => qc.invalidateQueries({ queryKey: key })

  if (!rule) return null

  const patchUpload = (key: string, p: Partial<Upload>) =>
    setUploads((us) => us.map((u) => (u.key === key ? { ...u, ...p } : u)))

  async function sendOne(file: File) {
    const uploadKey = `${file.name}-${++seq.current}`
    setUploads((us) => [...us, { key: uploadKey, name: file.name, progress: 0, error: null }])
    const prepared = await prepare(file, { platform, format })
    if ('error' in prepared) return patchUpload(uploadKey, { error: prepared.error })
    const p = prepared as PreparedMedia
    try {
      const { media, upload } = await api.create(cardId, {
        kind: p.kind,
        mime: p.file.type,
        bytes: p.file.size,
        ...(p.width ? { width: p.width } : {}),
        ...(p.height ? { height: p.height } : {}),
        ...(p.durationSeconds ? { durationSeconds: p.durationSeconds } : {}),
      })
      try {
        await api.upload(upload, p.file, (f) => patchUpload(uploadKey, { progress: f }))
      } catch {
        // Libera a vaga: a linha `pending` não pode segurar a regra de quantidade.
        await api.remove(cardId, media.id).catch(() => {})
        return patchUpload(uploadKey, { error: 'O envio falhou; tente de novo' })
      }
      await api.complete(cardId, media.id)
      setUploads((us) => us.filter((u) => u.key !== uploadKey))
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Não deu para enviar o arquivo'
      patchUpload(uploadKey, { error: msg.charAt(0).toUpperCase() + msg.slice(1) })
    }
    await reload()
  }

  async function onFiles(files: FileList | File[]) {
    for (const f of Array.from(files)) await sendOne(f)
  }

  async function move(index: number, delta: number) {
    const next = [...items]
    const [it] = next.splice(index, 1)
    next.splice(index + delta, 0, it!)
    qc.setQueryData(key, next)
    await api.reorder(cardId, next.map((m) => m.id))
    await reload()
  }

  async function remove(id: string) {
    await api.remove(cardId, id)
    await reload()
  }

  return (
    <section aria-label="Mídia" className="flex flex-col gap-3">
      <h3 className="text-body font-medium text-text-primary">Mídia</h3>
      <p className="text-caption text-text-secondary">{rule}</p>

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((m, i) => {
            const Icon = ICON[m.kind]
            return (
              <li key={m.id} className="flex items-center gap-3 rounded-md border border-border p-2" data-testid="media-item">
                {thumbs[m.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- URL assinada do Storage, de 10 min; nada passa pelo otimizador
                  <img src={thumbs[m.id]!} alt={`Mídia ${i + 1}`} className="size-12 rounded object-cover" />
                ) : (
                  <Icon aria-hidden className="size-6 text-text-secondary" />
                )}
                <span className="min-w-0 flex-1 truncate text-caption text-text-secondary">
                  {m.kind === 'video' ? 'Vídeo' : m.kind === 'image' ? 'Imagem' : 'PDF'} · {(m.bytes / 1024 / 1024).toFixed(1)} MB
                  {m.status === 'pending' && ' · enviando'}
                </span>
                {!locked && (
                  <span className="flex items-center gap-1">
                    <button type="button" aria-label={`Subir mídia ${i + 1}`} disabled={i === 0} onClick={() => void move(i, -1)}>
                      <ArrowUp className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Descer mídia ${i + 1}`}
                      disabled={i === items.length - 1}
                      onClick={() => void move(i, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" aria-label={`Apagar mídia ${i + 1}`} onClick={() => void remove(m.id)}>
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {uploads.map((u) => (
        <div key={u.key} className="flex flex-col gap-1 text-caption" data-testid="media-upload">
          <span className="flex items-center gap-2">
            {!u.error && <LoaderCircle aria-hidden className="size-3.5 animate-spin" />}
            {u.name}
          </span>
          {u.error ? (
            <span role="alert" className="text-error">
              {u.error}
            </span>
          ) : (
            <progress value={u.progress} max={1} aria-label={`Enviando ${u.name}`} className="h-1 w-full" />
          )}
        </div>
      ))}

      {locked ? (
        <p className="text-caption text-text-tertiary">A mídia não muda depois que a publicação começa.</p>
      ) : (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void onFiles(e.dataTransfer.files)
          }}
          className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border p-4 text-caption text-text-secondary"
        >
          <Upload aria-hidden className="size-5" />
          <span>Solte os arquivos aqui ou</span>
          <button
            type="button"
            className="cursor-pointer text-text-primary underline underline-offset-2"
            onClick={() => inputRef.current?.click()}
          >
            selecione do computador
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple={format === 'carousel' || format === 'image'}
            accept={ACCEPT[format]}
            aria-label="Arquivos de mídia"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) void onFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
      )}
    </section>
  )
}
