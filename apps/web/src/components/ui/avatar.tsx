'use client'

import { useState } from 'react'
import { cn } from '@/lib/cn'

export type AvatarSize = 24 | 28 | 32 | 40 | 48 | 64 | 88

const sizes: Record<AvatarSize, string> = {
  24: 'size-6 text-[10px]',
  28: 'size-7 text-micro',
  32: 'size-8 text-caption',
  40: 'size-10 text-sm',
  48: 'size-12 text-body',
  64: 'size-16 text-section',
  88: 'size-22 text-h2',
}

/** "Gabriel Barbosa" → "GB"; "@clinica.sorriso" → "CS"; "ana" → "AN". */
export function initials(name: string): string {
  const words = name
    .replace(/^@/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
  const first = words[0]
  const last = words[words.length - 1]
  if (!first || !last) return '?'
  if (words.length === 1) return first.slice(0, 2).toUpperCase()
  return (first.charAt(0) + last.charAt(0)).toUpperCase()
}

export type AvatarProps = {
  name: string
  src?: string | null
  size?: AvatarSize
  className?: string
}

/** Foto redonda; sem foto (ou se a URL expirar) mostra as iniciais sobre o gradiente de assinatura. */
export function Avatar({ name, src, size = 32, className }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const showImage = src && failedSrc !== src
  return (
    <span
      className={cn(
        'relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-medium text-primary-foreground',
        'bg-linear-[-122deg] from-brand via-brand-lime to-brand-blue',
        sizes[size],
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- URLs do Instagram expiram; nada passa pelo otimizador
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailedSrc(src)}
          // O erro pode acontecer antes da hidratação (img vinda do SSR): confere ao montar.
          ref={(el) => {
            if (el?.complete && el.naturalWidth === 0) setFailedSrc(src)
          }}
          className="size-full object-cover"
        />
      ) : (
        <span aria-label={name} role="img">
          {initials(name)}
        </span>
      )}
    </span>
  )
}
