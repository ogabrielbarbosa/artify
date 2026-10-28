import { ArrowRight, ArrowUpRight, Clapperboard, Eye, Flame, Heart, MessageCircle, Play, Sparkles, TrendingUp } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Image from 'next/image'
import type { CSSProperties } from 'react'
import { APP_HOME } from '@/lib/safe-next'
import { cn } from '@/lib/cn'
import { PillLink } from './parts'

type Outlier = 'viral' | 'hit' | 'above'

const OUTLIER: Record<Outlier, { icon: LucideIcon; className: string }> = {
  viral: { icon: Flame, className: 'bg-brand text-brand-foreground' },
  hit: { icon: TrendingUp, className: 'bg-outlier-hit/20 text-brand' },
  above: { icon: ArrowUpRight, className: 'bg-brand/8 text-outlier-above-fg' },
}

/** Os 4 posts de exemplo do .pen; `offset` é o degrau de cada coluna. */
const POSTS: {
  photo: string
  outlier: Outlier
  label: string
  handle: string
  when: string
  views: string
  likes: string
  comments: string
  topic: string
  offset: string
}[] = [
  { photo: '/landing/post-1.jpg', outlier: 'viral', label: 'Viral · 5,2×', handle: '@dra.marinaodonto', when: 'há 2 d', views: '182 mil', likes: '9,4 mil', comments: '612', topic: 'Clareamento: mito x verdade', offset: 'pt-[72px]' },
  { photo: '/landing/post-2.jpg', outlier: 'hit', label: 'Hit · 2,8×', handle: '@sorrisoperfeito.sp', when: 'há 5 h', views: '96,1 mil', likes: '5,2 mil', comments: '388', topic: 'Antes e depois em 30s', offset: 'pt-6' },
  { photo: '/landing/post-3.jpg', outlier: 'viral', label: 'Viral · 5,2×', handle: '@odontoclean', when: 'há 1 d', views: '61,8 mil', likes: '3,7 mil', comments: '201', topic: '3 erros na escovação', offset: '' },
  { photo: '/landing/post-4.jpg', outlier: 'above', label: 'Acima da média · 1,4×', handle: '@dr.lucasimplantes', when: 'há 3 d', views: '40,3 mil', likes: '2,4 mil', comments: '157', topic: 'Quanto custa um implante?', offset: 'pt-12' },
]

/** Hero (.pen "Section 1 · Hero"): cartão de 800 px com o brilho verde, título, CTAs e os posts de exemplo. */
export function Hero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="lg:px-20">
      <div className="relative isolate flex flex-col items-center overflow-hidden bg-[#0b0b0d] px-4 pt-16 md:px-16 lg:h-[800px] lg:pt-[88px]">
        {/* Brilhos (azul embaixo à esquerda, verde em cima à direita) respirando devagar, e a grade de pontos. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="landing-glow absolute -bottom-1/4 -left-1/4 h-[80%] w-[70%] rounded-full bg-[radial-gradient(closest-side,#e0eaff24,transparent)]" />
          <div className="landing-glow absolute -top-1/3 -right-1/4 h-[90%] w-[70%] rounded-full bg-[radial-gradient(closest-side,#e4ff5740,transparent)] [animation-delay:-4.5s]" />
          <div className="landing-dots absolute inset-0" />
        </div>
        <div className="landing-intro flex flex-col items-center gap-6">
          <a
            href="#comecar"
            className="group flex items-center gap-2 rounded-full bg-white/5 py-1 pr-3 pl-1 outline outline-1 -outline-offset-[0.5px] outline-border transition-colors hover:bg-white/10 hover:outline-brand-border"
          >
            <span className="relative flex h-6 items-center gap-1.5 rounded-full bg-brand px-2.5 text-[12px] font-medium text-brand-foreground">
              <span className="relative flex size-1.5">
                <span className="landing-ping absolute inset-0 rounded-full bg-brand-foreground/60" />
                <span className="relative size-1.5 rounded-full bg-brand-foreground" />
              </span>
              Novo
            </span>
            <span className="text-[13px] text-text-secondary">Conecte o autor.ai ao ChatGPT e ao Claude</span>
            <ArrowRight aria-hidden className="size-3.5 shrink-0 text-text-secondary transition-transform duration-300 group-hover:translate-x-0.5" />
          </a>
          <h1 className="max-w-[900px] text-center font-display text-[40px] leading-[1.05] font-semibold tracking-[-1.2px] text-text-primary md:text-[56px] lg:text-[68px] lg:leading-[69px] lg:tracking-[-2px]">
            Descubra o que <span className="landing-shine">viraliza</span> no seu nicho antes dos seus rivais.
          </h1>
          <p className="max-w-[640px] text-center text-[16px] leading-[1.5] text-text-secondary md:text-[18px] md:leading-[27px]">
            O autor.ai acompanha os perfis que competem com você, detecta os posts fora da curva e transforma o que funcionou em
            roteiros prontos para gravar.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {signedIn ? (
              <PillLink href={APP_HOME} icon={Sparkles}>
                Abrir o app
              </PillLink>
            ) : (
              <PillLink href="/cadastro" icon={Sparkles}>
                Começar grátis
              </PillLink>
            )}
            <PillLink href="#como-funciona" icon={Play} variant="outline">
              Ver como funciona
            </PillLink>
          </div>
          {!signedIn && <p className="text-[12px] text-text-tertiary">7 dias grátis · sem cartão de crédito</p>}
        </div>
        <div aria-hidden className="flex w-full justify-center gap-4 pt-16 max-lg:pb-16">
          {POSTS.map((post, i) => (
            <div
              key={post.handle}
              className={cn('landing-card-in shrink-0', post.offset, i > 1 && 'max-md:hidden')}
              style={{ '--i': i, '--tilt': `${(i - 1.5) * 3}deg` } as CSSProperties}
            >
              <div className="landing-float" style={{ '--i': i } as CSSProperties}>
                <PostPreview post={post} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function PostPreview({ post }: { post: (typeof POSTS)[number] }) {
  const outlier = OUTLIER[post.outlier]
  return (
    <div className="w-[240px] overflow-hidden rounded-[12px] bg-surface shadow-[0_24px_60px_-20px_#000] outline outline-1 -outline-offset-[0.5px] outline-border max-md:w-[160px]">
      <div className="relative flex h-[280px] flex-col justify-between p-2.5 max-md:h-[200px]">
        <Image src={post.photo} alt="" fill sizes="240px" className="object-cover" />
        <div className="relative flex items-center justify-between gap-1">
          <span className="flex h-[22px] items-center gap-[5px] rounded-[6px] bg-scrim px-[7px] text-[11px] font-medium text-text-primary">
            <Clapperboard className="size-3" />
            Reel
          </span>
          <span className={cn('flex h-6 items-center gap-[5px] rounded-full px-[9px] text-[12px] font-semibold whitespace-nowrap max-md:hidden', outlier.className)}>
            <outlier.icon className="size-3" />
            {post.label}
          </span>
        </div>
        <div className="relative flex justify-end">
          <span className="rounded-[4px] bg-scrim px-1.5 py-0.5 font-mono text-[11px] text-text-primary">0:42</span>
        </div>
      </div>
      <div className="flex flex-col gap-2.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-medium text-text-primary">{post.handle}</span>
          <span className="shrink-0 text-[12px] text-text-tertiary max-md:hidden">{post.when}</span>
        </div>
        <div className="flex items-center gap-3 text-[12px] font-medium text-text-secondary-fg">
          <Metric icon={Eye} value={post.views} />
          <Metric icon={Heart} value={post.likes} />
          <span className="max-md:hidden">
            <Metric icon={MessageCircle} value={post.comments} />
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 text-[12px] text-text-secondary">{post.topic}</span>
          <span className="flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-success-muted px-2.5 text-[11px] font-medium text-success max-md:hidden">
            <span className="size-1.5 rounded-full bg-success" />
            Analisado
          </span>
        </div>
      </div>
    </div>
  )
}

function Metric({ icon: Icon, value }: { icon: LucideIcon; value: string }) {
  return (
    <span className="flex items-center gap-1">
      <Icon className="size-[13px] text-text-secondary" />
      {value}
    </span>
  )
}
