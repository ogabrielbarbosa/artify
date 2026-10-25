'use client'

import { ImagePlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { DeckPhoto } from '@/lib/queries/carousel-deck'

const MAX_W = 1080
const MAX_H = 1350
const QUALITY = 0.85

/** Foto → JPEG que cabe em 1080×1350 (qualidade 0,85), no canvas do navegador. */
export async function compressPhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, MAX_W / bitmap.width, MAX_H / bitmap.height)
  const width = Math.max(1, Math.round(bitmap.width * k))
  const height = Math.max(1, Math.round(bitmap.height * k))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob) throw new Error('jpeg')
  return { blob, width, height }
}

/** Foto do slide: biblioteca da company, enviar, usar em todos, tirar e escurecer. */
export function PhotoPicker({
  photos,
  current,
  overlay,
  onPick,
  onUpload,
  onUseAll,
  onRemove,
  onOverlay,
}: {
  photos: DeckPhoto[]
  /** Foto do slide atual. */
  current: string | null
  overlay: number
  onPick(id: string): void
  onUpload(file: File): Promise<void>
  onUseAll(): void
  onRemove(): void
  onOverlay(v: number): void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      {photos.length > 0 ? (
        <div role="group" aria-label="Biblioteca de fotos" className="grid grid-cols-4 gap-2">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Foto ${i + 1}`}
              aria-pressed={p.id === current}
              onClick={() => onPick(p.id)}
              className={cn(
                'aspect-[4/5] cursor-pointer overflow-hidden rounded-xs border-2',
                p.id === current ? 'border-brand' : 'border-transparent hover:border-border-strong',
              )}
            >
              <img src={p.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : (
        <p className="text-caption text-text-tertiary">Nenhuma foto ainda. Envie uma para usar de fundo.</p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Arquivo da foto"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setBusy(true)
          try {
            await onUpload(file)
          } finally {
            setBusy(false)
          }
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={ImagePlus} loading={busy} onClick={() => input.current?.click()}>
          Enviar foto
        </Button>
        <Button size="sm" variant="ghost" disabled={!current} onClick={onUseAll}>
          Usar em todos
        </Button>
        <Button size="sm" variant="ghost" disabled={!current} onClick={onRemove}>
          Tirar foto
        </Button>
      </div>
      <label className="flex flex-col gap-1.5 text-sm text-text-secondary">
        <span className="flex justify-between">
          Escurecer a foto <span className="text-text-tertiary">{overlay}%</span>
        </span>
        <input type="range" min={0} max={80} step={5} value={overlay} onChange={(e) => onOverlay(Number(e.target.value))} className="accent-brand" />
      </label>
    </div>
  )
}
