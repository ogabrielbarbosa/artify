'use client'

import { VoiceGuideSection } from '@/components/business/BusinessSections'
import { BusinessForm } from '@/components/settings/BusinessForm'
import { CarouselStyleForm } from '@/components/settings/CarouselStyleForm'
import { SettingsSection } from '@/components/settings/SettingsSection'
import { DangerZone } from '@/components/settings/DangerZone'
import { PasswordForm } from '@/components/settings/PasswordForm'
import { ProfileForm } from '@/components/settings/ProfileForm'
import { ProjectForm } from '@/components/settings/ProjectForm'
import { PageHeader } from '@/components/shell/PageHeader'
import { useWorkspace } from '@/lib/workspace'

/** Configurações (mapa §8): meu negócio, visual do carrossel, projeto, perfil, senha e zona de perigo. */
export default function ConfiguracoesPage() {
  const { companyName } = useWorkspace()
  return (
    <>
      <PageHeader title="Configurações" actions={<p className="text-sm text-text-tertiary">Projeto · {companyName}</p>} />
      <div className="px-4 pt-2 pb-12 md:px-10 md:pt-4 md:pb-12">
        <div className="max-w-240">
          <BusinessForm />
          <SettingsSection
            id="guia-de-voz"
            title="Guia de voz"
            description="Como você fala, tirado dos seus posts. O assistente lê antes de escrever roteiros e legendas."
          >
            <VoiceGuideSection />
          </SettingsSection>
          <CarouselStyleForm />
          <ProjectForm />
          <ProfileForm />
          <PasswordForm />
          <DangerZone />
        </div>
      </div>
    </>
  )
}
