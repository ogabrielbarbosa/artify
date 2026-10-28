import { Bot, SquareCode } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Ícones oficiais em `public/ai/` (os mesmos do diálogo "Conecte sua IA"). */
const OFFICIAL: Record<string, string> = { ChatGPT: 'chatgpt', Claude: 'claude', 'Claude Code': 'claude' }

/**
 * Logo do assistente num quadrado claro, como o ícone de um app. `name` é o rótulo (`assistantLabel`):
 * ChatGPT e Claude têm o oficial; o Cursor, um ícone de editor; o resto, um robô genérico. `decorative`
 * quando o nome já está escrito ao lado (aba, botão): o leitor de tela não repete.
 */
export function AssistantLogo({
  name,
  size = 'md',
  decorative = false,
  className,
}: {
  name: string
  size?: 'sm' | 'md'
  decorative?: boolean
  className?: string
}) {
  const file = OFFICIAL[name]
  const Fallback = name === 'Cursor' ? SquareCode : Bot
  return (
    <span
      aria-hidden={decorative || undefined}
      className={cn(
        'grid shrink-0 place-items-center bg-white ring-1 ring-black/5',
        size === 'sm' ? 'size-5 rounded-[5px]' : 'size-9 rounded-sm shadow-raised',
        className,
      )}
    >
      {file ? (
        // eslint-disable-next-line @next/next/no-img-element -- SVG estático pequeno, sem otimização
        <img src={`/ai/${file}.svg`} alt={decorative ? '' : name} className={size === 'sm' ? 'size-3.5' : 'size-5'} />
      ) : (
        <Fallback role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : name} className={cn('text-black/70', size === 'sm' ? 'size-3.5' : 'size-4.5')} />
      )}
    </span>
  )
}
