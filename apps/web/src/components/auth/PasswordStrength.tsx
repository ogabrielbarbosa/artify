import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/cn'

export const MIN_PASSWORD = 8

export type Strength = { level: 'weak' | 'medium' | 'strong'; bars: 1 | 2 | 3 | 4; message: string }

/** Força da senha: abaixo de 8 caracteres é fraca (e não deixa enviar); forte tem números e símbolos. */
export function passwordStrength(password: string): Strength {
  if (password.length < MIN_PASSWORD) {
    return { level: 'weak', bars: 1, message: 'Senha fraca — use 8+ caracteres, com números e símbolos.' }
  }
  const missing = [!/\d/.test(password) && 'números', !/[^\p{L}\d]/u.test(password) && 'símbolos'].filter(Boolean)
  if (missing.length > 0) {
    return { level: 'medium', bars: 2, message: `Senha média — adicione ${missing.join(' e ')}.` }
  }
  return {
    level: 'strong',
    bars: password.length >= 16 ? 4 : 3,
    message: `Senha forte — ${password.length} caracteres, com números e símbolos.`,
  }
}

/** Barras (4) + mensagem; some com o campo vazio (salvo `show`, ex.: depois de tentar enviar). */
export function PasswordStrength({ password, id, show = false }: { password: string; id?: string; show?: boolean }) {
  if (!password && !show) return null
  const s = passwordStrength(password)
  const strong = s.level === 'strong'
  return (
    <div id={id} className="flex flex-col gap-2.5" aria-live="polite">
      <div aria-hidden className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn('h-0.75 rounded-pill', i <= s.bars ? (strong ? 'bg-success' : 'bg-warning') : 'bg-accent-surface')}
          />
        ))}
      </div>
      <p className={cn('flex items-center gap-1.5 text-caption', strong ? 'text-success' : 'text-warning')}>
        {strong ? <ShieldCheck aria-hidden className="size-3.5 shrink-0" /> : <TriangleAlert aria-hidden className="size-3.5 shrink-0" />}
        {s.message}
      </p>
    </div>
  )
}
