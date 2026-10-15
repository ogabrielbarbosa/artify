'use client'

import { Lock } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Alert, Button, Input, useToast } from '@/components/ui'
import { useUpdateProfile } from '@/lib/queries/settings'
import { useWorkspace } from '@/lib/workspace'
import { SettingsSection } from './SettingsSection'

/** Perfil (mapa §8): nome editável (`PATCH /v1/profile`) e e-mail só leitura. */
export function ProfileForm() {
  const ws = useWorkspace()
  const { toast } = useToast()
  const update = useUpdateProfile()
  const [name, setName] = useState(ws.name ?? '')
  const [nameError, setNameError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (update.isPending) return
    setFailed(false)
    if (!name.trim()) {
      setNameError('Informe seu nome')
      return
    }
    setNameError(null)
    try {
      await update.mutateAsync({ name: name.trim() })
      toast({ title: 'Perfil salvo' })
    } catch {
      setFailed(true)
    }
  }

  return (
    <SettingsSection title="Perfil" description="Seus dados de acesso ao autor.ai.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {failed && <Alert tone="error" title="Não foi possível salvar o perfil" description="Tente de novo em instantes." />}
        <Input
          label="Nome"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameError(null)
          }}
          error={nameError ?? undefined}
          autoComplete="name"
        />
        <Input
          label="E-mail"
          value={ws.email}
          disabled
          readOnly
          trailing={<Lock aria-hidden className="size-4 shrink-0 text-text-secondary" />}
          helper="Para trocar o e-mail, fale com o suporte."
        />
        <div className="flex justify-end">
          <Button type="submit" loading={update.isPending}>
            Salvar
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}
