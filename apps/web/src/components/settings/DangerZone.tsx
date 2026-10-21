import { Trash2 } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { SettingsSection } from './SettingsSection'

/** Zona de perigo (fora do MVP): "Apagar projeto" só aparece desabilitado. */
export function DangerZone() {
  return (
    <SettingsSection title="Zona de perigo" description="Ações permanentes. Pense duas vezes.">
      <div className="flex flex-col gap-4 rounded-md border border-error/25 bg-error/4 p-6 md:flex-row md:items-center md:justify-between md:gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-body font-medium text-text-primary">Apagar projeto</h3>
            <Badge size="sm">em breve</Badge>
          </div>
          <p className="text-sm text-text-secondary">
            Remove posts, perfis de inspiração, pesquisas do dia, pipeline e conexões do projeto. Não dá para desfazer.
          </p>
        </div>
        <Button variant="destructive" icon={Trash2} disabled className="self-start md:self-auto">
          Apagar projeto
        </Button>
      </div>
    </SettingsSection>
  )
}
