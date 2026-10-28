import { AtSign, Flame, PenLine, ScanSearch, WandSparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CSSProperties } from 'react'
import { cn } from '@/lib/cn'

/** O 02 fica em destaque, como no .pen (borda verde e texto claro). */
const STEPS: { icon: LucideIcon; title: string; desc: string; active?: boolean }[] = [
  { icon: AtSign, title: 'Adicione seus rivais', desc: 'Cole o @ dos perfis que disputam a mesma audiência. O autor.ai coleta os posts automaticamente.' },
  { icon: Flame, title: 'Veja o que saiu da curva', desc: 'Cada post é comparado com a média do próprio perfil. Viral, hit ou abaixo — sem achismo.', active: true },
  { icon: ScanSearch, title: 'Entenda o porquê', desc: 'Gancho, tema, formato e duração de cada outlier, analisados por IA.' },
  { icon: PenLine, title: 'Gere o roteiro', desc: 'Leve o padrão vencedor para o seu pipeline e grave com um roteiro no seu tom de voz.' },
]

const LEGEND = [
  { label: 'Viral', className: 'bg-outlier-viral' },
  { label: 'Hit', className: 'bg-outlier-hit' },
  { label: 'Acima', className: 'bg-outlier-above' },
  { label: 'Média', className: 'bg-outlier-average' },
  { label: 'Abaixo', className: 'bg-outlier-below' },
]

/** Barras do "Radar de outliers" (altura em px no .pen, de um gráfico de 262). */
const BARS: [number, string][] = [
  [70, 'bg-outlier-average'], [52, 'bg-outlier-below'], [96, 'bg-outlier-average'], [150, 'bg-outlier-above'],
  [64, 'bg-outlier-below'], [88, 'bg-outlier-average'], [262, 'bg-outlier-viral'], [120, 'bg-outlier-above'],
  [58, 'bg-outlier-below'], [196, 'bg-outlier-hit'], [80, 'bg-outlier-average'], [110, 'bg-outlier-above'],
  [46, 'bg-outlier-below'], [230, 'bg-outlier-viral'],
]

/** "Section 2 · Como funciona": passos à esquerda e o painel do radar à direita. */
export function HowItWorks() {
  return (
    <section id="como-funciona" className="flex scroll-mt-4 flex-col gap-10 px-4 py-20 md:px-8 lg:gap-14 lg:px-32 lg:py-28">
      <div data-reveal-stagger className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-4">
          <p className="font-mono text-[12px] tracking-[1.5px] text-brand">COMO FUNCIONA</p>
          <h2 className="font-display text-[34px] leading-[1.05] font-semibold tracking-[-1px] text-text-primary md:text-[48px] md:leading-[50px] md:tracking-[-1.4px]">
            Do perfil do rival ao seu <br className="max-md:hidden" />
            próximo roteiro.
          </h2>
        </div>
        <p className="max-w-[400px] text-[16px] leading-6 text-text-secondary">
          Pare de adivinhar pauta. O autor.ai mostra, com dados, o que o seu nicho já provou que funciona.
        </p>
      </div>
      <div className="flex flex-col gap-12 lg:flex-row">
        <ol data-reveal-stagger className="flex flex-col lg:w-[420px] lg:shrink-0">
          {STEPS.map((s) => (
            <li
              key={s.title}
              className={cn(
                'group flex gap-4 py-5 pl-5 transition-colors duration-300',
                s.active ? 'border-l-2 border-brand bg-linear-to-r from-brand/6 to-transparent' : 'border-l border-border hover:border-text-tertiary',
              )}
            >
              <s.icon aria-hidden className={cn('size-[18px] shrink-0 transition-colors duration-300', s.active ? 'text-brand' : 'text-text-tertiary group-hover:text-text-secondary')} />
              <div className="flex flex-col gap-1.5">
                <h3 className={cn('font-display text-[18px] font-medium transition-colors duration-300', s.active ? 'text-text-primary' : 'text-text-secondary group-hover:text-text-primary')}>
                  {s.title}
                </h3>
                <p className={cn('text-[14px] leading-[21px]', s.active ? 'text-text-secondary' : 'text-text-tertiary')}>{s.desc}</p>
              </div>
            </li>
          ))}
        </ol>
        <div data-reveal="scale" className="flex min-w-0 flex-1 flex-col gap-7 rounded-[20px] bg-surface p-5 shadow-[0_40px_80px_-40px_#e4ff5722] outline outline-1 -outline-offset-[0.5px] outline-border md:p-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-1">
              <h3 className="font-display text-[18px] font-medium text-text-primary">Radar de outliers</h3>
              <p className="text-[13px] text-text-tertiary">4 rivais · últimos 30 dias · 186 posts</p>
            </div>
            <ul className="flex flex-wrap items-center gap-3.5">
              {LEGEND.map((l) => (
                <li key={l.label} className="flex items-center gap-1.5 text-[12px] text-text-secondary">
                  <span className={cn('size-2 rounded-[2px]', l.className)} />
                  {l.label}
                </li>
              ))}
            </ul>
          </div>
          <div data-bars aria-hidden className="flex h-[200px] items-end gap-1 border-b border-border md:h-[270px] md:gap-2">
            {BARS.map(([h, color], i) => (
              <div
                key={i}
                className={cn('flex-1 rounded-t-[4px]', color, color === 'bg-outlier-viral' && 'shadow-[0_0_24px_#e4ff5755]')}
                style={{ height: `${(h / 270) * 100}%`, '--i': i } as CSSProperties}
              />
            ))}
          </div>
          <div data-reveal style={{ '--reveal-delay': '700ms' } as CSSProperties} className="flex flex-col gap-4 rounded-[12px] bg-brand/5 p-4 outline outline-1 -outline-offset-[0.5px] outline-brand-border md:flex-row md:items-center">
            <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-brand">
              <Flame aria-hidden className="size-[18px] text-brand-foreground" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-[14px] font-medium text-text-primary">@dra.marinaodonto viralizou 2 vezes falando de clareamento</p>
              <p className="text-[13px] text-text-secondary">
                Gancho em pergunta + antes e depois nos 3 primeiros segundos. Média de 5,2× o alcance normal.
              </p>
            </div>
            <span className="inline-flex h-8 w-fit shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[14px] font-medium text-primary-foreground">
              <WandSparkles aria-hidden className="size-4" />
              Gerar roteiro
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
