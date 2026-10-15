'use client'

import { CircleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { Alert, Button, Input } from '@/components/ui'
import { getSupabaseBrowser } from '@/lib/supabase-browser'
import { AuthCard } from './AuthCard'

type LoginError = 'credentials' | 'unconfirmed' | 'unknown' | null

/** Login com e-mail e senha; sucesso vai para `next` (já sanitizado pela página). */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<LoginError>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error: err } = await getSupabaseBrowser().auth.signInWithPassword({ email: email.trim(), password })
    if (err) {
      setLoading(false)
      setError(
        err.code === 'invalid_credentials' ? 'credentials' : err.code === 'email_not_confirmed' ? 'unconfirmed' : 'unknown',
      )
      return
    }
    // O (app)/layout manda para o onboarding se a company ainda não tem conta própria.
    router.replace(next)
  }

  return (
    <AuthCard className="max-w-105">
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {error === 'credentials' && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title="E-mail ou senha incorretos"
            description="Confira os dados e tente de novo."
          />
        )}
        {error === 'unconfirmed' && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title="Confirme seu e-mail para entrar"
            description="Abra o link que enviamos para o seu e-mail."
          />
        )}
        {error === 'unknown' && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title="Não foi possível entrar agora"
            description="Tente de novo em instantes."
          />
        )}
        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="voce@exemplo.com"
        />
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="login-password" className="text-body font-medium text-text-primary">
              Senha
            </label>
            <Link
              href="/recuperar-senha"
              className="rounded-xs text-sm text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Esqueci minha senha
            </Link>
          </div>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error === 'credentials' || undefined}
          />
        </div>
        <Button type="submit" loading={loading} className="mt-1 h-11 w-full">
          Entrar
        </Button>
      </form>
    </AuthCard>
  )
}
