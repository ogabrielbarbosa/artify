'use client'

import { useState, type FormEvent } from 'react'
import { MIN_PASSWORD } from '@/components/auth/PasswordStrength'
import { Alert, Button, Input, useToast } from '@/components/ui'
import { getSupabaseBrowser } from '@/lib/supabase-browser'
import { useWorkspace } from '@/lib/workspace'
import { SettingsSection } from './SettingsSection'

type Errors = { current?: string; next?: string; confirm?: string }

/**
 * Senha (mapa §8): confere a atual (`signInWithPassword`, o `updateUser` sozinho não pede)
 * e troca com `supabase.auth.updateUser`.
 */
export function PasswordForm() {
  const { email } = useWorkspace()
  const { toast } = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (loading) return
    setFailed(false)
    const found: Errors = {}
    if (!current) found.current = 'Informe a senha atual'
    if (next.length < MIN_PASSWORD) found.next = `Use pelo menos ${MIN_PASSWORD} caracteres`
    if (confirm !== next) found.confirm = 'As senhas não coincidem'
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setLoading(true)
    try {
      const supabase = getSupabaseBrowser()
      const check = await supabase.auth.signInWithPassword({ email, password: current })
      if (check.error) {
        setErrors({ current: 'Senha atual incorreta' })
        return
      }
      const { error } = await supabase.auth.updateUser({ password: next })
      if (error) {
        setFailed(true)
        return
      }
      setCurrent('')
      setNext('')
      setConfirm('')
      toast({ title: 'Senha alterada' })
    } catch {
      // Rede caiu (fetch rejeitou): mesmo aviso, e o botão volta.
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <SettingsSection title="Senha" description="Use pelo menos 8 caracteres, com números e símbolos.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {failed && <Alert tone="error" title="Não foi possível trocar a senha" description="Tente de novo em instantes." />}
        <Input
          label="Senha atual"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          error={errors.current}
        />
        <div className="grid gap-5 md:grid-cols-2">
          <Input
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            placeholder="Mínimo 8 caracteres"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={errors.next}
          />
          <Input
            label="Confirmar nova senha"
            type="password"
            autoComplete="new-password"
            placeholder="Repita a nova senha"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={errors.confirm}
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="outline" loading={loading}>
            Trocar senha
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}
