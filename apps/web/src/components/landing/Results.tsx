import { ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/cn'
import { CountUp } from './motion'
import { ArrowLink } from './parts'

/** `count`: o número que o CountUp anima; `value` fica no .pen como referência do texto final. */
const STATS: { value: string; count: { to: number; decimals?: number; suffix: string }; desc: string; link: string; brand?: boolean }[] = [
  { value: '5,2×', count: { to: 5.2, decimals: 1, suffix: '×' }, desc: 'alcance médio dos posts virais que o radar detecta nos perfis rivais.', link: 'Como medimos', brand: true },
  { value: '12 mil+', count: { to: 12, suffix: ' mil+' }, desc: 'posts analisados por semana em nichos de saúde, beleza e serviços.', link: 'Ver nichos' },
  { value: '3 min', count: { to: 3, suffix: ' min' }, desc: 'do outlier encontrado ao roteiro pronto no seu pipeline.', link: 'Ver um exemplo' },
]

const QUOTES = [
  {
    quote: '“Parei de postar no escuro. Agora sei exatamente qual tema meus concorrentes já validaram.”',
    initials: 'CR',
    name: 'Dra. Camila Reis',
    role: 'Clínica Sorriso · @clinicasorriso',
    avatar: 'bg-brand-lime',
  },
  {
    quote: '“O radar achou um formato de carrossel que triplicou nosso alcance em duas semanas.”',
    initials: 'RM',
    name: 'Rafael Monteiro',
    role: 'Social media · Agência Pulso',
    avatar: 'bg-brand-blue',
  },
]

/** "Section 3 · Resultados": números e depoimentos (conteúdo do .pen). */
export function Results() {
  return (
    <section id="resultados" className="flex scroll-mt-4 flex-col items-center gap-10 px-4 py-20 md:px-8 lg:gap-14 lg:px-32 lg:py-28">
      <div data-reveal-stagger className="flex flex-col items-center gap-4 text-center">
        <h2 className="font-display text-[34px] leading-[1.1] font-semibold tracking-[-1px] text-text-primary md:text-[48px] md:tracking-[-1.4px]">
          Dados do seu nicho, não do algoritmo.
        </h2>
        <p className="text-[16px] text-text-secondary">
          Criadores e clínicas usam o autor.ai para decidir a pauta da semana em minutos.
        </p>
      </div>
      <div data-reveal-stagger className="flex w-full flex-col overflow-hidden rounded-[12px] bg-bg-deep outline outline-1 -outline-offset-[0.5px] outline-border md:flex-row">
        {STATS.map((s, i) => (
          <div
            key={s.value}
            className={cn(
              'flex flex-1 flex-col gap-3 px-8 py-10 transition-colors duration-500 hover:bg-white/2',
              i > 0 && 'border-border max-md:border-t md:border-l',
            )}
          >
            <p className={cn('font-display text-[56px] leading-none font-medium tracking-[-2px] md:text-[64px]', s.brand ? 'text-brand' : 'text-text-primary')}>
              <CountUp {...s.count} />
            </p>
            <p className="text-[14px] leading-[21px] text-text-secondary">{s.desc}</p>
            <div className="pt-4">
              <ArrowLink href="#como-funciona" icon={ArrowUpRight}>
                {s.link}
              </ArrowLink>
            </div>
          </div>
        ))}
      </div>
      <div data-reveal-stagger className="flex w-full flex-col gap-4 md:flex-row">
        {QUOTES.map((q) => (
          <figure key={q.name} className="landing-lift flex flex-1 flex-col gap-6 rounded-[12px] bg-surface p-8 outline outline-1 -outline-offset-[0.5px] outline-border">
            <blockquote className="font-display text-[20px] leading-[28px] tracking-[-0.3px] text-text-primary md:text-[22px] md:leading-[30px]">
              {q.quote}
            </blockquote>
            <figcaption className="flex items-center gap-3">
              <span className={cn('grid size-9 place-items-center rounded-full text-[13px] font-semibold text-primary-foreground', q.avatar)}>
                {q.initials}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] font-medium text-text-primary">{q.name}</span>
                <span className="text-[12px] text-text-tertiary">{q.role}</span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}
