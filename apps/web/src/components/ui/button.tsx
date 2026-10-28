import type { LucideIcon } from 'lucide-react'
import { LoaderCircle } from 'lucide-react'
import { Slot } from 'radix-ui'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/lib/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
/** md H40 · sm H32 · icon 40×40 · icon-sm 32×32 (o tamanho das telas). */
export type ButtonSize = 'md' | 'sm' | 'icon' | 'icon-sm'

export const focusRing =
  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

const base = cn(
  'inline-flex shrink-0 items-center justify-center rounded-pill text-body font-medium whitespace-nowrap',
  'press disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  focusRing,
)

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-[0_0_0_4px_rgb(250_250_250/0.08)]',
  secondary: 'bg-secondary text-text-secondary-fg border border-input-border hover:bg-accent-surface',
  outline: 'border border-border-strong text-text-primary hover:bg-accent-surface',
  ghost: 'text-text-secondary hover:bg-accent-surface hover:text-text-primary',
  destructive: 'bg-error text-white hover:bg-error/85',
}

// Em tela de toque (`coarse:`) os pequenos sobem a 40 px; com mouse ficam como no desenho.
const sizes: Record<ButtonSize, string> = {
  md: 'h-10 px-4.5 gap-2 [&_svg]:size-4',
  sm: 'h-8 px-3.5 gap-1.5 [&_svg]:size-4 coarse:h-10',
  icon: 'size-10 [&_svg]:size-4.5',
  'icon-sm': 'size-8 [&_svg]:size-4 coarse:size-10',
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Desabilita, marca `aria-busy` e troca o ícone por um spinner. */
  loading?: boolean
  /** Ícone lucide à esquerda do texto. */
  icon?: LucideIcon
  /** Renderiza o filho (ex.: `<Link>`) com o estilo do botão. */
  asChild?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  asChild = false,
  disabled,
  className,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(base, variants[variant], sizes[size], className)
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle aria-hidden className="animate-spin" /> : Icon && <Icon aria-hidden />}
      {children}
    </button>
  )
}
