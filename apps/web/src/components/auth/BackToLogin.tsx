import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'

export function BackToLogin() {
  return (
    <Link
      href="/login"
      className="inline-flex items-center justify-center gap-2 self-center rounded-xs text-body text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ArrowLeft aria-hidden className="size-3.5" />
      Voltar para o login
    </Link>
  )
}
