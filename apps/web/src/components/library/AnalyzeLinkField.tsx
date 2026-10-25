'use client'

import { Link as LinkIcon, LoaderCircle, Sparkles, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui'
import { focusRing } from '@/components/ui/button'
import { cn } from '@/lib/cn'
import { ApiError } from '@/lib/api'
import { useAnalyzeLink } from '@/lib/queries/posts'

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.code === 'invalid_url') return 'Esse link não parece um post do Instagram ou do LinkedIn'
  return 'Não deu para analisar agora. Tente de novo.'
}

/**
 * "Analisar link" (mapa §4.1): um botão redondo com o ícone de link que abre para o lado e vira o
 * campo de colar o link de um Reel ou post (Instagram ou LinkedIn) → `analyzePostUrl`. Ao enviar ele
 * volta a ser o botão, girando enquanto houver link em análise (`processing`).
 */
export function AnalyzeLinkField({
  onStarted,
  processing = 0,
  className,
}: {
  onStarted: (link: { jobId: string; url: string }) => void
  /** Links enviados que ainda estão em análise. */
  processing?: number
  className?: string
}) {
  const analyze = useAnalyzeLink()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputId = useId()
  const errorId = `${inputId}-error`

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const close = (refocus = true) => {
    setOpen(false)
    setUrl('')
    setError(null)
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = url.trim()
    if (!value) return
    setError(null)
    try {
      const { jobId } = await analyze.mutateAsync({ url: value })
      close()
      onStarted({ jobId, url: value })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  // Clicou fora com o campo vazio: fecha sozinho. (Pelo clique, não pelo blur: o foco some por um
  // instante quando o botão vira o campo, e o blur fecharia na hora de abrir.)
  const empty = !url.trim() && !analyze.isPending
  useEffect(() => {
    if (!open || !empty) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
        setError(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, empty])

  const busy = processing > 0
  return (
    // Aberto no celular, o campo ocupa uma linha inteira (o resto da barra desce).
    <div ref={rootRef} className={cn('relative shrink-0', open && 'max-sm:w-full', className)}>
      <form
        onSubmit={submit}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        className={cn(
          'flex h-10 items-center overflow-hidden rounded-pill border bg-input transition-[width,border-color] duration-300 ease-out',
          open ? 'w-full focus-within:outline-2 focus-within:outline-ring sm:w-[26rem]' : 'w-10',
          error ? 'border-error' : busy && !open ? 'border-brand-lime/60' : 'border-input-border',
        )}
      >
        {open ? (
          <>
            <LinkIcon aria-hidden className="ml-3.5 size-4 shrink-0 text-brand-lime" />
            <label htmlFor={inputId} className="sr-only">
              Analisar link
            </label>
            <input
              ref={inputRef}
              id={inputId}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setError(null)
              }}
              placeholder="Cole o link de um post do Instagram ou do LinkedIn"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-body text-text-primary outline-none placeholder:text-text-tertiary max-md:text-body-lg"
            />
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => close()}
              className="mr-1 grid size-7 coarse:size-9 shrink-0 cursor-pointer place-items-center rounded-pill text-text-tertiary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X aria-hidden className="size-4" />
            </button>
            <Button type="submit" size="sm" icon={Sparkles} loading={analyze.isPending} className="mr-1 shrink-0">
              Analisar
            </Button>
          </>
        ) : (
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen(true)}
            aria-label={busy ? `Analisando ${processing === 1 ? '1 link' : `${processing} links`} · colar outro link` : 'Colar link para analisar'}
            title={busy ? 'Analisando… clique para colar outro link' : 'Colar link para analisar'}
            className={cn(
              'grid size-full shrink-0 cursor-pointer place-items-center rounded-pill text-brand-lime transition-colors hover:bg-accent-surface',
              focusRing,
            )}
          >
            {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <LinkIcon aria-hidden className="size-4" />}
          </button>
        )}
      </form>
      {busy && !open && (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-pill bg-brand-lime px-1 text-[10px] leading-none font-semibold text-black"
        >
          {processing}
        </span>
      )}
      {error && open && (
        <p id={errorId} role="alert" className="absolute top-full right-0 z-10 mt-1 pr-4 text-caption whitespace-nowrap text-error">
          {error}
        </p>
      )}
    </div>
  )
}
