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
    <header className="flex h-[72px] items-center justify-between border-b border-border-strong px-4 pt-safe md:px-8 lg:px-32">
      <Link href="/" aria-label="autor.ai" className="rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-ring">
        <Logo />
      </Link>
      <nav aria-label="Seções" className="hidden items-center gap-8 md:flex">
        {LINKS.map((l) => (
          <a key={l.label} href={l.href} className="text-[14px] text-text-secondary transition-colors hover:text-text-primary">
            {l.label}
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
