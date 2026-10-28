import { ArrowRight, Bot, Calendar, Sparkles, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { InstagramIcon } from '@/components/ui/instagram-icon'
import { APP_HOME } from '@/lib/safe-next'
import { ArrowLink, PillLink } from './parts'

/** `to`: para onde o link do passo leva quem já tem conta (sem conta, vai ao cadastro). */
const STEPS: { icon: LucideIcon; n: string; title: string; desc: string; link: string; to: string }[] = [
  { icon: InstagramIcon, n: '01', title: 'Conecte seu Instagram', desc: 'Login seguro via Meta. Puxamos seus posts para criar a sua linha de base.', link: 'Conectar conta', to: '/conexoes' },
  { icon: Users, n: '02', title: 'Adicione até 5 rivais', desc: 'Cole os @ dos concorrentes e receba o primeiro radar em poucos minutos.', link: 'Escolher rivais', to: '/conexoes/inspiracao' },
  { icon: Bot, n: '03', title: 'Conecte seu assistente', desc: 'Use seus dados dentro do ChatGPT ou do Claude via MCP, sem copiar e colar.', link: 'Ver integrações', to: '/conexoes/assistente' },
]

/** "Section 4 · CTA": cartão com brilho verde no topo, CTAs e os três passos. */
export function FinalCta({ signedIn }: { signedIn: boolean }) {
  return (
    <section id="comecar" className="scroll-mt-4 lg:px-20">
      <div className="relative isolate flex flex-col items-center gap-6 overflow-hidden bg-[#0b0b0d] px-4 py-20 md:px-12 lg:py-24">
        <div
          aria-hidden
          className="landing-glow pointer-events-none absolute -top-1/3 left-1/2 -z-10 h-[90%] w-[90%] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,#e4ff5733,transparent)]"
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-px bg-linear-to-r from-transparent via-brand/60 to-transparent" />
        <div data-reveal-stagger className="flex flex-col items-center gap-6">
          <h2 className="text-center font-display text-[36px] leading-[1.05] font-semibold tracking-[-1px] text-text-primary md:text-[52px] md:leading-[55px] md:tracking-[-1.6px]">
            Seu próximo viral já está <br className="max-md:hidden" />
            no feed de alguém.
          </h2>
          <p className="text-center text-[16px] text-text-secondary">Comece em três passos. Leva menos tempo do que gravar um story.</p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 pb-6">
            {signedIn ? (
              <PillLink href={APP_HOME} icon={Sparkles}>
                Abrir o app
              </PillLink>
            ) : (
              <PillLink href="/cadastro" icon={Sparkles}>
                Criar conta grátis
              </PillLink>
            )}
            <PillLink href="#" icon={Calendar} variant="outline">
              Agendar demo
            </PillLink>
          </div>
        </div>
        <ol data-reveal-stagger className="flex w-full flex-col gap-4 md:flex-row">
          {STEPS.map((s) => (
            <li key={s.n} className="landing-lift flex flex-1 flex-col gap-3 rounded-[12px] bg-scrim p-6 outline outline-1 -outline-offset-[0.5px] outline-border">
              <div className="flex items-center justify-between">
                <s.icon aria-hidden className="size-5 text-text-primary" />
                <span className="font-mono text-[12px] text-text-tertiary">{s.n}</span>
              </div>
              <h3 className="font-display text-[18px] font-medium text-text-primary">{s.title}</h3>
              <p className="text-[14px] leading-[21px] text-text-secondary">{s.desc}</p>
              <div className="pt-2">
                <ArrowLink href={signedIn ? s.to : '/cadastro'} icon={ArrowRight}>
                  {s.link}
                </ArrowLink>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
