import { LifeBuoy } from 'lucide-react'
import type { ReactNode } from 'react'
import { Logo } from '@/components/shell/Logo'

/** Telas de autenticação: sem sidebar; fundo com o radial da marca, topo (logo · Ajuda) e rodapé. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-bg pt-safe pb-safe">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_45%_at_50%_45%,var(--color-brand-muted),transparent_70%)] opacity-40"
      />
      <header className="relative flex h-19 items-center justify-between px-4 sm:px-10">
        <Logo />
        <span className="inline-flex items-center gap-2 text-sm text-text-secondary">
          <LifeBuoy aria-hidden className="size-3.75" />
          Ajuda
        </span>
      </header>
      <main className="relative flex flex-1 flex-col items-center justify-center gap-7 px-4 py-10">{children}</main>
      <footer className="relative flex h-13.5 items-center justify-between gap-4 px-4 text-caption text-text-tertiary sm:px-10">
        <span>© 2026 autor.ai</span>
        <span className="flex gap-5">
          <span>Termos</span>
          <span>Privacidade</span>
          <span>Status</span>
        </span>
      </footer>
    </div>
  )
}
