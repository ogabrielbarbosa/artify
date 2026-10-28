import type { Metadata } from 'next'
import { FinalCta } from '@/components/landing/FinalCta'
import { Hero } from '@/components/landing/Hero'
import { HowItWorks } from '@/components/landing/HowItWorks'
import { LandingFooter } from '@/components/landing/LandingFooter'
import { LandingNav } from '@/components/landing/LandingNav'
import { ScrollReveal } from '@/components/landing/motion'
import { Divider } from '@/components/landing/parts'
import { Results } from '@/components/landing/Results'
import { getSupabaseServer } from '@/lib/supabase-server'
import '@/components/landing/landing.css'

export const metadata: Metadata = {
  title: 'autor.ai — descubra o que viraliza no seu nicho',
  description:
    'O autor.ai acompanha os perfis que competem com você, detecta os posts fora da curva e transforma o que funcionou em roteiros prontos para gravar.',
}

/** Landing pública (frame "autor.ai · Landing" do .pen); logado, os CTAs viram "Abrir o app". */
export default async function LandingPage() {
  const supabase = await getSupabaseServer()
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)

  return (
    <div className="relative mx-auto w-full max-w-[1440px] overflow-x-clip">
      <ScrollReveal />
      <div aria-hidden className="landing-progress fixed inset-x-0 top-0 z-50 h-0.5 bg-brand" />
      {/* Guias de coluna do .pen (x 80 e 1360), só no desktop; acima dos cartões e do nav fixo, de ponta a ponta. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-20 z-[45] hidden w-px bg-border-strong lg:block" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-20 z-[45] hidden w-px bg-border-strong lg:block" />
      <LandingNav signedIn={signedIn} />
      <main>
        <Hero signedIn={signedIn} />
        <Divider />
        <HowItWorks />
        <Divider />
        <Results />
        <Divider />
        <FinalCta signedIn={signedIn} />
        <Divider inset={false} />
      </main>
      <LandingFooter />
    </div>
  )
}
