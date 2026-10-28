import { Logo } from '@/components/shell/Logo'

const LINKS = ['Privacidade', 'Termos', 'Contato', 'Instagram']

/** Footer (.pen: p 28/128): logo + © à esquerda, links à direita. */
export function LandingFooter() {
  return (
    <footer data-reveal="fade" className="flex flex-col gap-6 px-4 pt-7 pb-[max(28px,env(safe-area-inset-bottom))] md:flex-row md:items-center md:justify-between md:px-8 lg:px-32">
      <div className="flex items-center gap-4">
        <Logo />
        <span className="text-[13px] text-text-tertiary">© 2026 autor.ai</span>
      </div>
      <nav aria-label="Rodapé" className="flex flex-wrap gap-6">
        {LINKS.map((l) => (
          <a key={l} href="#" className="text-[13px] text-text-secondary transition-colors hover:text-text-primary">
            {l}
          </a>
        ))}
      </nav>
    </footer>
  )
}
