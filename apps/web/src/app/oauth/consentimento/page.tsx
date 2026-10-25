import type { Metadata } from 'next'
import { ConsentCard } from '@/components/oauth/ConsentCard'
import { Logo } from '@/components/shell/Logo'

export const metadata: Metadata = { title: 'Conectar assistente · autor.ai' }

/**
 * Consentimento OAuth do MCP (mapa de telas §7.1). Fora do grupo `(app)`: sem
 * barra lateral, sem `WorkspaceProvider` (não manda ao onboarding nem usa a
 * company em que o superadmin está agindo). O proxy deixa passar sem sessão;
 * o `ConsentCard` manda ao login preservando o `authorization_id`.
 */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { authorization_id: id } = await searchParams
  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-x-hidden bg-bg px-4 pt-[calc(2.5rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] sm:py-20">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_45%_at_50%_45%,var(--color-brand-muted),transparent_70%)] opacity-25"
      />
      <main className="relative flex w-full flex-col items-center gap-8">
        <Logo />
        <ConsentCard authorizationId={typeof id === 'string' && id ? id : null} />
        <footer className="flex gap-5 text-caption text-text-tertiary">
          <span>Termos</span>
          <span>Privacidade</span>
          <span>Ajuda</span>
        </footer>
      </main>
    </div>
  )
}
