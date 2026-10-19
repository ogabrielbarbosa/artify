'use client'

import type { OAuthAuthorizationDetails } from '@supabase/supabase-js'
import type { LucideIcon } from 'lucide-react'
import { ArrowLeftRight, ChartColumn, CircleAlert, SquareKanban, ShieldCheck, Sparkles, UserPlus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { LogoGlyph } from '@/components/shell/Logo'
import { Alert, Avatar, Button, Skeleton } from '@/components/ui'
import { navigateTo } from '@/lib/navigate'
import { getSupabaseBrowser } from '@/lib/supabase-browser'

/** O que o cliente poderá fazer (mapa de telas §7.1). */
const PERMISSIONS: { icon: LucideIcon; title: string; description: string }[] = [
  { icon: ChartColumn, title: 'Ler posts e métricas', description: 'Biblioteca, outliers e desempenho seu e dos perfis de inspiração.' },
  {
    icon: UserPlus,
    title: 'Adicionar contas e disparar coletas',
    description: 'Incluir perfis de inspiração e subreddits e atualizar os dados.',
  },
  { icon: SquareKanban, title: 'Criar e editar a pipeline', description: 'Ideias, roteiros e carrosséis no seu quadro.' },
]

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'ready'; details: OAuthAuthorizationDetails; project: string | null }

/** Host do `redirect_uri` (para a pessoa ver para onde o code vai); inválido → nada. */
function hostOf(uri: string): string | null {
  try {
    return new URL(uri).host || null
  } catch {
    return null
  }
}

const consentPath = (id: string) => `/oauth/consentimento?authorization_id=${encodeURIComponent(id)}`
const loginUrl = (id: string) => `/login?next=${encodeURIComponent(consentPath(id))}`

/**
 * Consentimento OAuth do MCP: o Supabase manda para cá com `authorization_id`.
 * Sem sessão → login (volta para cá); com sessão, mostra o pedido e aprova ou
 * nega pela API de OAuth do Supabase, seguindo o `redirect_url` que ela devolve.
 */
export function ConsentCard({ authorizationId }: { authorizationId: string | null }) {
  const router = useRouter()
  const [state, setState] = useState<State>({ kind: authorizationId ? 'loading' : 'invalid' })
  const [deciding, setDeciding] = useState<'approve' | 'deny' | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!authorizationId) return
    let cancelled = false
    const supabase = getSupabaseBrowser()
    void (async () => {
      const { data: session } = await supabase.auth.getClaims()
      if (cancelled) return
      if (!session?.claims) {
        router.replace(loginUrl(authorizationId))
        return
      }
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
      if (cancelled) return
      if (error || !data) {
        setState({ kind: 'invalid' })
        return
      }
      // Já consentido antes: o Supabase devolve direto o redirect com o code.
      if (!('authorization_id' in data)) {
        navigateTo(data.redirect_url)
        return
      }
      // "no projeto X" só quando há uma company só (superadmin enxerga todas).
      const { data: companies } = await supabase.from('company').select('name').limit(2)
      if (cancelled) return
      setState({ kind: 'ready', details: data, project: companies?.length === 1 ? companies[0]!.name : null })
    })()
    return () => {
      cancelled = true
    }
  }, [authorizationId, router])

  async function decide(choice: 'approve' | 'deny') {
    if (state.kind !== 'ready') return
    setDeciding(choice)
    setFailed(false)
    const { oauth } = getSupabaseBrowser().auth
    const id = state.details.authorization_id
    const { data, error } =
      choice === 'approve'
        ? await oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await oauth.denyAuthorization(id, { skipBrowserRedirect: true })
    if (error || !data?.redirect_url) {
      setDeciding(null)
      setFailed(true)
      return
    }
    navigateTo(data.redirect_url)
  }

  async function switchAccount() {
    if (!authorizationId) return
    await getSupabaseBrowser().auth.signOut()
    router.replace(loginUrl(authorizationId))
  }

  if (state.kind === 'invalid') {
    return (
      <Card>
        <div className="p-6 sm:p-8">
          <Alert
            tone="error"
            icon={CircleAlert}
            title="Pedido inválido ou expirado"
            description="Volte ao seu assistente e comece a conexão de novo."
          />
        </div>
      </Card>
    )
  }

  if (state.kind === 'loading') {
    return (
      <Card>
        <div className="flex flex-col items-center gap-4 p-8" aria-busy>
          <Skeleton className="h-14 w-40" />
          <Skeleton className="h-7 w-72" />
          <Skeleton className="h-40 w-full" />
        </div>
      </Card>
    )
  }

  const { details, project } = state
  const client = details.client.name?.trim() || 'Um aplicativo'
  const email = details.user.email
  const returnHost = hostOf(details.redirect_uri)

  return (
    <Card>
      <div className="flex flex-col items-center gap-5 px-6 pt-8 pb-7 text-center sm:px-8">
        <div className="flex items-center gap-3" aria-hidden>
          <span className="grid size-13 place-items-center rounded-md border border-border-strong bg-muted text-text-primary">
            <Sparkles className="size-5" />
          </span>
          <span className="flex items-center gap-1.5 text-text-tertiary">
            <span className="size-1 rounded-full bg-current" />
            <span className="grid size-6 place-items-center rounded-full bg-muted">
              <ArrowLeftRight className="size-3" />
            </span>
            <span className="size-1 rounded-full bg-current" />
          </span>
          <span className="grid size-13 place-items-center rounded-md border border-border-strong bg-muted">
            <span className="grid size-6.5 place-items-center rounded-[4px] bg-brand text-brand-foreground">
              <LogoGlyph className="h-3.75 w-3.25" />
            </span>
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-h2 font-medium text-text-primary">{client} quer acessar sua conta</h1>
          {project && <p className="text-body text-text-secondary">no projeto {project}</p>}
        </div>
      </div>

      <div className="flex items-center gap-3 border-y border-border px-6 py-3.5 sm:px-8">
        <Avatar name={email} size={24} />
        <p className="min-w-0 flex-1 truncate text-sm text-text-secondary">
          Entrando como <span className="font-medium text-text-primary">{email}</span>
        </p>
        <button
          type="button"
          onClick={switchAccount}
          className="shrink-0 rounded-xs text-sm text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Não é você?
        </button>
      </div>

      <div className="flex flex-col gap-4 px-6 py-6 sm:px-8">
        <p className="text-sm text-text-secondary">O {client} poderá:</p>
        <ul className="flex flex-col gap-4">
          {PERMISSIONS.map(({ icon: Icon, title, description }) => (
            <li key={title} className="flex items-start gap-3.5">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-sm bg-muted text-text-primary">
                <Icon className="size-4" />
              </span>
              <div className="flex flex-col gap-0.5">
                <span className="text-body font-medium text-text-primary">{title}</span>
                <span className="text-sm text-text-secondary">{description}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="flex items-start gap-2 text-caption leading-relaxed text-text-tertiary">
          <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Você pode revogar o acesso quando quiser em Conectar assistente. O {client} nunca vê sua senha.
        </p>
        {returnHost && <p className="text-caption text-text-tertiary">Depois volta para {returnHost}</p>}
        {failed && (
          <Alert
            tone="error"
            icon={CircleAlert}
            title="Não foi possível concluir"
            description="O pedido pode ter expirado. Tente de novo ou recomece pelo seu assistente."
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-border px-6 py-5 sm:px-8">
        <Button
          variant="outline"
          className="h-11"
          loading={deciding === 'deny'}
          disabled={deciding !== null}
          onClick={() => decide('deny')}
        >
          Negar
        </Button>
        <Button className="h-11" loading={deciding === 'approve'} disabled={deciding !== null} onClick={() => decide('approve')}>
          Permitir
        </Button>
      </div>
    </Card>
  )
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full max-w-115 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-overlay">
      {children}
    </div>
  )
}
