'use client'

import { OwnAccountSection } from '@/components/connections/OwnAccountSection'
import { onboardingHref, ONBOARDING_STEP } from './OnboardingShell'

/**
 * F — passo 1 do onboarding: os mesmos cartões de Conexões → Minhas redes (conexão oficial, ou o
 * @/link no modo limitado). A volta do OAuth é este passo. Sem jobs ao vivo aqui: a coleta aparece
 * no Dashboard.
 */
export function StepNetworks() {
  return <OwnAccountSection activeJobs={[]} variant="onboarding" returnTo={onboardingHref(ONBOARDING_STEP.redes) as `/onboarding?passo=${number}`} />
}
