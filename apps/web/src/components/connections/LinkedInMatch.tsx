'use client'

import { useState, type FormEvent } from 'react'
import { Alert, Avatar, Button, Input, LinkedinIcon } from '@/components/ui'
import type { LinkedInCandidate } from '@/lib/queries/networks'

/**
 * LinkedIn conectado sem perfil: a busca pela foto do OAuth não teve certeza. A pessoa escolhe um
 * dos candidatos ("Sou eu") ou cola o link; o erro da api aparece no campo.
 */
export function LinkedInMatch({
  candidates,
  onConfirm,
}: {
  candidates: LinkedInCandidate[]
  onConfirm: (a: { handle?: string; profileUrl?: string }) => Promise<void>
}) {
  const [link, setLink] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  async function confirm(key: string, a: { handle?: string; profileUrl?: string }) {
    setBusy(key)
    setError(null)
    try {
      await onConfirm(a)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não deu para confirmar; tente de novo')
    } finally {
      setBusy(null)
    }
  }

  function submitLink(e: FormEvent) {
    e.preventDefault()
    if (!link.trim()) return setError('Cole o link do seu perfil (linkedin.com/in/seu-nome)')
    void confirm('link', { profileUrl: link.trim() })
  }

  return (
    <Alert
      tone="warning"
      title={
        candidates.length > 0
          ? 'Não achamos seu perfil para ler os posts. É um destes?'
          : 'Não achamos seu perfil para ler os posts. Cole o link dele.'
      }
      description={
        <div className="mt-2 flex flex-col gap-3">
          {candidates.length > 0 && (
            <ul className="flex flex-col gap-2">
              {candidates.map((c) => (
                <li key={c.handle} className="flex items-center gap-3">
                  <Avatar name={c.name} src={c.photo} size={32} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body text-text-primary">{c.name}</span>
                    <span className="truncate text-caption text-text-tertiary">
                      {[c.headline, c.location].filter(Boolean).join(' · ') || `in/${c.handle}`}
                    </span>
                  </div>
                  <Button size="sm" variant="secondary" loading={busy === c.handle} onClick={() => void confirm(c.handle, { handle: c.handle })}>
                    Sou eu
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={submitLink} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <Input
              aria-label="Link do seu perfil"
              icon={LinkedinIcon}
              value={link}
              onChange={(e) => {
                setLink(e.target.value)
                setError(null)
              }}
              placeholder="linkedin.com/in/seu-nome"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              wrapperClassName="sm:flex-1"
              error={error}
            />
            <Button type="submit" variant="secondary" loading={busy === 'link'}>
              Confirmar
            </Button>
          </form>
        </div>
      }
    />
  )
}
