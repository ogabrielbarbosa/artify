import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthHeading } from '@/components/auth/AuthCard'
import { SignupForm } from '@/components/auth/SignupForm'

export const metadata: Metadata = { title: 'Criar conta · autor.ai' }

export default function SignupPage() {
  return (
    <>
      <AuthHeading title="Crie sua conta" subtitle="Descubra o que viraliza no seu nicho — e transforme em roteiro." />
      <SignupForm />
      <p className="text-body text-text-secondary">
        Já tem conta?{' '}
        <Link href="/login" className="ml-1 font-medium text-text-primary hover:underline">
          Entrar
        </Link>
      </p>
    </>
  )
}
