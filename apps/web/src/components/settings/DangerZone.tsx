'use client'

import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Alert, Button, ConfirmDialog, Input } from '@/components/ui'
import { useDeleteCompany } from '@/lib/queries/connections'
import { leaveDeletedCompany, useWorkspace } from '@/lib/workspace'
import { SettingsSection } from './SettingsSection'

/** Zona de perigo: "Apagar projeto" (`DELETE /v1/company`), confirmado digitando o nome do projeto. */
export function DangerZone() {
  const { companyName } = useWorkspace()
  const remove = useDeleteCompany()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const matches = typed.trim() === companyName.trim()

  async function confirm() {
    if (!matches || remove.isPending) return
    try {
      await remove.mutateAsync()
      setOpen(false)
      leaveDeletedCompany()
    } catch {
      // O erro aparece no próprio diálogo.
    }
  }

  return (
    <SettingsSection title="Zona de perigo" description="Ações permanentes. Pense duas vezes.">
      <div className="flex flex-col gap-4 rounded-md border border-error/25 bg-error/4 p-6 md:flex-row md:items-center md:justify-between md:gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-body font-medium text-text-primary">Apagar projeto</h3>
          <p className="text-sm text-text-secondary">
            Remove posts, perfis de inspiração, pesquisas do dia, pipeline e conexões do projeto. Não dá para desfazer.
          </p>
        </div>
        <Button
          variant="destructive"
          icon={Trash2}
          className="self-start md:self-auto"
          onClick={() => {
            setTyped('')
            remove.reset()
            setOpen(true)
          }}
        >
          Apagar projeto
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Apagar o projeto ${companyName}?`}
        description="Tudo do projeto sai de vez: posts, análises, perfis de inspiração, pesquisas do dia, pipeline, carrosséis e conexões. Você recomeça num projeto vazio."
        confirmLabel="Apagar projeto"
        confirmIcon={Trash2}
        confirmDisabled={!matches}
        destructive
        loading={remove.isPending}
        onConfirm={() => void confirm()}
      >
        <div className="flex flex-col gap-4">
          {remove.isError && (
            <Alert
              tone="error"
              title="Não foi possível apagar o projeto"
              description={remove.error.status === 403 ? 'Só quem criou o projeto pode apagá-lo.' : 'Tente de novo em instantes.'}
            />
          )}
          <Input
            label={`Digite ${companyName} para confirmar`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        </div>
      </ConfirmDialog>
    </SettingsSection>
  )
}
