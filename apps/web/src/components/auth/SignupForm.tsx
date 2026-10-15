'use client'

import { CircleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { Alert, Button, Input } from '@/components/ui'
import { getSupabaseBrowser } from '@/lib/supabase-browser'
import { AuthCard } from './AuthCard'
import { MIN_PASSWORD, PasswordStrength } from './PasswordStrength'

type SignupError = 'exists' | 'weak' | 'confirm' | 'unknown' | null

/** Cadastro: o trigger do banco cria profile, company (nome ou o e-mail) e o vínculo de dono. */
export function SignupForm() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<SignupError>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < MIN_PASSWORD) {
      setError('weak')
      return
    }
    setLoading(true)
    const { data, error: err } = await getSupabaseBrowser().auth.signUp({
      email: email.trim(),
      password,
      options: { data: { name: name.trim(), company_name: companyName.trim() || null } },
    })
    if (err) {
      setLoading(false)
      if (err.code === 'user_already_exists' || err.code === 'email_exists') setError('exists')
      else if (err.code === 'weak_password') setError('weak')
      else setError('unknown')
      return
    }
    if (!data.session) {
      // Com confirmação de e-mail ligada não há sessão ainda.
      setLoading(false)
      setError('confirm')
      return
    }
    router.replace('/onboarding')
  }

  return (
    <AuthCard className="max-w-110">
      <form onSubmit={submit} className="flex flex-col gap-4.5" noValidate>
        {error === 'exists' && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title="Este e-mail já tem conta"
            description={
              <>
                <Link href="/login" className="text-text-primary underline">
                  Entre
                </Link>{' '}
                ou{' '}
                <Link href="/recuperar-senha" className="text-text-primary underline">
                  recupere a senha
                </Link>
                .
              </>
            }
          />
        )}
        {error === 'unknown' && (
          <Alert tone="error" icon={CircleAlert} title="Não foi possível criar a conta agora" description="Tente de novo em instantes." />
        )}
        {error === 'confirm' && (
          <Alert tone="info" title="Confirme seu e-mail" description={`Enviamos um link para ${email.trim()}.`} />
        )}
        <Input label="Nome" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        <Input
          label={
            <>
              Nome do projeto ou marca <span className="font-normal text-text-tertiary">(opcional)</span>
            </>
          }
          autoComplete="organization"
          placeholder="Ex.: Clínica Sorriso"
          helper="Se vazio, usamos seu e-mail."
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
        />
        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="flex flex-col gap-2.5">
          <Input
            label="Senha"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error === 'weak' || undefined}
            aria-describedby="signup-strength"
          />
          <PasswordStrength id="signup-strength" password={password} show={error === 'weak'} />
        </div>
        <Button type="submit" loading={loading} className="mt-1 h-11 w-full">
          Criar conta
        </Button>
        <p className="text-center text-caption leading-relaxed text-text-tertiary">
          Ao criar a conta, você concorda com os Termos de Uso e a Política de Privacidade.
        </p>
      </form>
    </AuthCard>
  )
}
