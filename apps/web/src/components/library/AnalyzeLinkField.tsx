'use client'

import { Link as LinkIcon, Sparkles } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import { ApiError } from '@/lib/api'
import { useAnalyzeLink } from '@/lib/queries/posts'

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.code === 'invalid_url') return 'Esse link não parece um post do Instagram ou do LinkedIn'
  return 'Não deu para analisar agora. Tente de novo.'
}

/** "Analisar link" (mapa §4.1): cola o link de um Reel ou post (Instagram ou LinkedIn) → `analyzePostUrl`. */
export function AnalyzeLinkField({
  onStarted,
  className,
}: {
  onStarted: (link: { jobId: string; url: string }) => void
  className?: string
}) {
  const analyze = useAnalyzeLink()
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const errorId = `${inputId}-error`

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = url.trim()
    if (!value) return
    setError(null)
    try {
      const { jobId } = await analyze.mutateAsync({ url: value })
      setUrl('')
      onStarted({ jobId, url: value })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <form onSubmit={submit} className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div
        className={cn(
          'flex h-10 items-center gap-2.5 rounded-pill border bg-input pr-1 pl-4',
          'focus-within:outline-2 focus-within:outline-ring',
          error ? 'border-error' : 'border-input-border',
        )}
      >
        <LinkIcon aria-hidden className="size-4 shrink-0 text-brand-lime" />
        <label htmlFor={inputId} className="sr-only">
          Analisar link
        </label>
        <input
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
          className="h-full min-w-0 flex-1 bg-transparent text-body text-text-primary outline-none placeholder:text-text-tertiary"
        />
        <Button type="submit" size="sm" icon={Sparkles} loading={analyze.isPending}>
          Analisar
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="pl-4 text-caption text-error">
          {error}
        </p>
      )}
    </form>
  )
}
