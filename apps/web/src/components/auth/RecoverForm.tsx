'use client'

import { CircleAlert, KeyRound, MailCheck, Pencil, Send } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Input } from '@/components/ui'
import { getSupabaseBrowser } from '@/lib/supabase-browser'
import { AuthCard, AuthCardHeader } from './AuthCard'
import { BackToLogin } from './BackToLogin'

const RESEND_SECONDS = 60

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** Recuperar senha: pede o link (`resetPasswordForEmail` → /redefinir-senha) e confirma o envio. */
export function RecoverForm() {
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function send(to: string) {
    setLoading(true)
    setFailed(false)
    const { error } = await getSupabaseBrowser().auth.resetPasswordForEmail(to, {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    })
    setLoading(false)
    if (error) {
      setFailed(true)
      return
    }
    setSentTo(to)
    setWait(RESEND_SECONDS)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const to = email.trim()
    if (to) void send(to)
  }

  if (sentTo) {
    return (
      <AuthCard className="max-w-105 gap-6 p-7 sm:p-9">
        <AuthCardHeader icon={MailCheck} tone="success" title="Enviamos um link para seu e-mail">
          Confira a caixa de entrada de <span className="break-words">{sentTo}</span>. O link vale por 1 hora — olhe também o
          spam.
        </AuthCardHeader>
        {failed && <Alert tone="error" icon={CircleAlert} title="Não foi possível reenviar agora" description="Tente de novo em instantes." />}
        <div className="flex items-center justify-between gap-3 rounded-md bg-muted px-4 py-3 text-sm">
          <span className="text-text-primary">Não recebeu?</span>
          {wait > 0 ? (
            <span className="font-mono text-text-tertiary">Reenviar em {mmss(wait)}</span>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={() => void send(sentTo)}
              className="cursor-pointer rounded-xs font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
            >
              Reenviar
            </button>
          )}
        </div>
        <Button
          variant="outline"
          icon={Pencil}
          className="h-11 w-full"
          onClick={() => {
            setSentTo(null)
            setFailed(false)
          }}
        >
          Usar outro e-mail
        </Button>
        <BackToLogin />
      </AuthCard>
    )
  }

  return (
    <AuthCard className="max-w-105 p-7 sm:p-9">
      <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
        <AuthCardHeader icon={KeyRound} title="Recuperar senha">
          Informe o e-mail da sua conta e enviaremos um link para você criar uma nova senha.
        </AuthCardHeader>
        {failed && <Alert tone="error" icon={CircleAlert} title="Não foi possível enviar o link agora" description="Tente de novo em instantes." />}
        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" icon={Send} loading={loading} className="h-11 w-full">
          Enviar link
        </Button>
        <BackToLogin />
      </form>
    </AuthCard>
  )
}
