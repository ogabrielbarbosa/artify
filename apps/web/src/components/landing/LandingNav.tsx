import Link from 'next/link'
import { Logo } from '@/components/shell/Logo'
import { APP_HOME } from '@/lib/safe-next'
import { PillLink } from './parts'

const LINKS = [
  { href: '#resultados', label: 'Recursos' },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#comecar', label: 'Assistentes' },
  { href: '#', label: 'Preços' },
]

/** Nav (.pen: H72, p 0/128, borda de baixo): logo, âncoras e Entrar + Começar grátis (ou Abrir o app). */
export function LandingNav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-40 flex h-[72px] items-center justify-between border-b border-border-strong bg-bg/70 px-4 pt-safe backdrop-blur-xl backdrop-saturate-150 md:px-8 lg:px-32">
      <Link href="/" aria-label="autor.ai" className="rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
        <Logo />
      </Link>
      <nav aria-label="Seções" className="hidden items-center gap-8 md:flex">
        {LINKS.map((l) => (
          <a key={l.label} href={l.href} className="group relative text-[14px] text-text-secondary transition-colors hover:text-text-primary">
            {l.label}
            <span aria-hidden className="absolute inset-x-0 -bottom-1 h-px origin-left scale-x-0 bg-brand transition-transform duration-300 ease-(--ease-out-expo) group-hover:scale-x-100" />
          </a>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        {signedIn ? (
          <PillLink href={APP_HOME} size="md">
            Abrir o app
          </PillLink>
        ) : (
          <>
            <PillLink href="/login" variant="ghost">
              Entrar
            </PillLink>
            <PillLink href="/cadastro" size="md">
              Começar grátis
            </PillLink>
          </>
        )}
      </div>
    </header>
  )
}
