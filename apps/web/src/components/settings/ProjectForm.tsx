'use client'

import { useState, type FormEvent } from 'react'
import { Alert, Button, Input, useToast } from '@/components/ui'
import { useUpdateCompany } from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'
import { SettingsSection } from './SettingsSection'

/** Projeto (mapa §8): nome e nicho da company → `PATCH /v1/company`. */
export function ProjectForm() {
  const ws = useWorkspace()
  const { toast } = useToast()
  const update = useUpdateCompany()
  const [name, setName] = useState(ws.companyName)
  const [niche, setNiche] = useState(ws.niche ?? '')
  const [nameError, setNameError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (update.isPending) return
    setFailed(false)
    if (!name.trim()) {
      setNameError('Informe o nome do projeto')
      return
    }
    setNameError(null)
    try {
      await update.mutateAsync({ name: name.trim(), niche: niche.trim() || null })
      toast({ title: 'Projeto salvo' })
    } catch {
      setFailed(true)
    }
  }

  return (
    <SettingsSection title="Projeto" description="Como seu assistente identifica este projeto.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {failed && <Alert tone="error" title="Não foi possível salvar o projeto" description="Tente de novo em instantes." />}
        <Input
          label="Nome do projeto"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameError(null)
          }}
          error={nameError ?? undefined}
          autoComplete="off"
        />
        <Input
          label="Nicho"
          value={niche}
          onChange={(e) => setNiche(e.target.value)}
          helper="Seu assistente usa isso para entender seu conteúdo."
          autoComplete="off"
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
