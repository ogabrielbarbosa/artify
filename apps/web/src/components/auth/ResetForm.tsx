'use client'

import { Check, CircleAlert, CircleCheck, House, LockKeyhole, LogIn } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Input, Skeleton } from '@/components/ui'
import { getSupabaseBrowser } from '@/lib/supabase-browser'
import { AuthCard, AuthCardHeader } from './AuthCard'
import { BackToLogin } from './BackToLogin'
import { MIN_PASSWORD, PasswordStrength } from './PasswordStrength'

const REDIRECT_SECONDS = 5

type Phase = { name: 'checking' } | { name: 'invalid' } | { name: 'form'; email: string } | { name: 'done' }

/**
 * Redefinir senha: o link do e-mail abre esta rota com a sessão de recuperação (o cliente troca o
 * `code` da URL ao iniciar); `updateUser({ password })` e, depois, para `/`.
 */
export function ResetForm() {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>({ name: 'checking' })
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [wait, setWait] = useState(REDIRECT_SECONDS)

  useEffect(() => {
    let alive = true
    void getSupabaseBrowser()
      .auth.getSession()
      .then(({ data }) => {
        if (!alive) return
        const email = data.session?.user.email
        setPhase(email ? { name: 'form', email } : { name: 'invalid' })
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (phase.name !== 'done') return
    if (wait <= 0) {
      router.replace('/')
      return
    }
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [phase.name, wait, router])

  const weak = password.length < MIN_PASSWORD
  const matches = confirm.length > 0 && confirm === password

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (weak || !matches) return
    setLoading(true)
    setFailed(false)
    const supabase = getSupabaseBrowser()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setLoading(false)
      setFailed(true)
      return
    }
    // Por segurança, derruba as sessões abertas em outros dispositivos (melhor esforço).
    await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined)
    setPhase({ name: 'done' })
  }

  if (phase.name === 'checking') {
    return (
      <AuthCard className="max-w-105 gap-4 p-7 sm:p-9">
        <Skeleton className="size-11 rounded-md" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-10 w-full" />
      </AuthCard>
    )
  }

  if (phase.name === 'invalid') {
    return (
      <AuthCard className="max-w-105 gap-6 p-7 sm:p-9">
        <AuthCardHeader icon={LockKeyhole} title="Link inválido ou expirado">
          Peça um novo link para criar sua senha. Ele vale por 1 hora.
        </AuthCardHeader>
        <Button asChild className="h-11 w-full">
          <Link href="/recuperar-senha">Pedir novo link</Link>
        </Button>
        <BackToLogin />
      </AuthCard>
    )
  }

  if (phase.name === 'done') {
    return (
      <AuthCard className="max-w-105 gap-6 p-7 sm:p-9">
        <AuthCardHeader icon={CircleCheck} tone="success" title="Senha redefinida">
          Tudo certo! Sua senha foi alterada. Por segurança, encerramos as sessões abertas em outros dispositivos.
        </AuthCardHeader>
        <div className="flex items-center justify-between gap-3 rounded-md bg-muted px-4 py-3 text-sm" role="status">
          <span className="text-text-primary">Redirecionando para o login</span>
          <span className="font-mono text-text-tertiary">em 0:{String(Math.max(wait, 0)).padStart(2, '0')}</span>
        </div>
        <Button icon={LogIn} className="h-11 w-full" onClick={() => router.replace('/')}>
          Ir para o login
        </Button>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-2 self-center rounded-xs text-body text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <House aria-hidden className="size-3.5" />
          Voltar para o início
        </Link>
      </AuthCard>
    )
  }

  return (
    <AuthCard className="max-w-105 p-7 sm:p-9">
      <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
        <AuthCardHeader icon={LockKeyhole} title="Criar nova senha">
          Defina a nova senha de <span className="break-words">{phase.email}</span>. Evite repetir senhas que você usa em
          outros serviços.
        </AuthCardHeader>
        {failed && (
          <Alert tone="error" icon={CircleAlert} title="Não foi possível salvar a senha" description="Tente de novo ou peça um novo link." />
        )}
        <div className="flex flex-col gap-2.5">
          <Input
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={(submitted && weak) || undefined}
            aria-describedby="reset-strength"
          />
          <PasswordStrength id="reset-strength" password={password} show={submitted && weak} />
        </div>
        <Input
          label="Confirmar nova senha"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={submitted && !matches ? 'As senhas não coincidem' : undefined}
          helper={
            matches ? (
              <span className="flex items-center gap-1.5 text-success">
                <Check aria-hidden className="size-3.5" />
                As senhas coincidem
              </span>
            ) : undefined
          }
        />
        <Button type="submit" icon={Check} loading={loading} className="h-11 w-full">
          Salvar nova senha
        </Button>
        <BackToLogin />
      </form>
    </AuthCard>
  )
}
