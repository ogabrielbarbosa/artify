import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthHeading } from '@/components/auth/AuthCard'
import { LoginForm } from '@/components/auth/LoginForm'
import { safeNext } from '@/lib/safe-next'

export const metadata: Metadata = { title: 'Entrar · autor.ai' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams
  return (
    <>
      <AuthHeading title="Bem-vindo de volta" subtitle="Entre para ver o que está performando no seu nicho." />
      <LoginForm next={safeNext(typeof next === 'string' ? next : null)} />
      <p className="text-body text-text-secondary">
        Ainda não tem conta?{' '}
        <Link href="/cadastro" className="ml-1 font-medium text-text-primary hover:underline">
          Criar conta
        </Link>
      </p>
    </>
  )
}
