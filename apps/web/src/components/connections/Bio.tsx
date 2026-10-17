import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** `@fulano` solto no texto; o lookbehind deixa de fora o `@` de e-mail (`a@b.com`). */
const MENTION = /(?<![\w.])@([A-Za-z0-9._]{1,30})/g

const linkClass =
  'rounded-xs font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring'

/** Texto da bio com as menções viradas link para o perfil no Instagram. */
function withMentions(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(MENTION)) {
    // Handle do Instagram não termina em `.`: pontos finais são pontuação do texto.
    const handle = m[1]!.replace(/\.+$/, '')
    if (!handle) continue
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push(
      <a
        key={m.index}
        href={`https://www.instagram.com/${handle}/`}
        target="_blank"
        rel="noopener noreferrer"
        className={linkClass}
      >
        @{handle}
      </a>,
    )
    last = m.index + 1 + handle.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

const COLLAPSE_CHARS = 280
const COLLAPSE_LINES = 4

/**
 * Bio do perfil com as quebras de linha mantidas. `collapsible` recolhe um texto longo (o "sobre" do
 * LinkedIn) em 4 linhas com "ver mais"; `mentions: false` não vira `@fulano` em link do Instagram.
 */
export function Bio({
  text,
  className,
  collapsible = false,
  mentions = true,
}: {
  text: string
  className?: string
  collapsible?: boolean
  mentions?: boolean
}) {
  const [open, setOpen] = useState(false)
  const long = collapsible && (text.length > COLLAPSE_CHARS || text.split('\n').length > COLLAPSE_LINES)
  const collapsed = long && !open
  return (
    <div className="flex flex-col items-start gap-1">
      <p
        data-testid="profile-bio"
        data-collapsed={long ? String(collapsed) : undefined}
        className={cn('whitespace-pre-line text-body text-text-secondary', collapsed && 'line-clamp-4', className)}
      >
        {mentions ? withMentions(text) : text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="cursor-pointer rounded-xs text-caption font-medium text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          {open ? 'ver menos' : 'ver mais'}
        </button>
      )}
    </div>
  )
}

/** Só `http(s)` vira link; mostrado sem o protocolo e sem a barra final. */
export function BioLink({ url }: { url: string }) {
  let safe: URL | null = null
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') safe = parsed
  } catch {
    // Não é URL: fica como texto.
  }
  if (!safe) return <span className="break-all text-body text-text-secondary">{url}</span>
  const label = url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
  return (
    <a href={safe.href} target="_blank" rel="noopener noreferrer" className={cn(linkClass, 'break-all text-body')}>
      {label}
    </a>
  )
}
