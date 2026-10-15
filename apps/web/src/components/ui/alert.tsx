import type { LucideIcon } from 'lucide-react'
import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type AlertTone = 'info' | 'success' | 'warning' | 'error'

const tones: Record<AlertTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: 'bg-info-muted border-info/25', icon: 'text-info', Icon: Info },
  success: { box: 'bg-success-muted border-success/25', icon: 'text-success', Icon: CircleCheck },
  warning: { box: 'bg-warning-muted border-warning/25', icon: 'text-warning', Icon: TriangleAlert },
  error: { box: 'bg-error-muted border-error/25', icon: 'text-error', Icon: CircleX },
}

export type AlertProps = {
  tone?: AlertTone
  title: ReactNode
  description?: ReactNode
  /** Ação à direita (ex.: Button "Recarregar"). */
  action?: ReactNode
  /** Troca o ícone padrão do tom (ex.: `CircleAlert` no erro de login). */
  icon?: LucideIcon
  className?: string
}

export function Alert({ tone = 'info', title, description, action, icon, className }: AlertProps) {
  const t = tones[tone]
  const Icon = icon ?? t.Icon
  return (
    <div
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-md border p-4', t.box, className)}
    >
      <Icon aria-hidden className={cn('mt-px size-4.5 shrink-0', t.icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body font-medium text-text-primary">{title}</p>
        {description && <div className="text-sm leading-[1.45] text-text-secondary">{description}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  )
}
