// Nomes e números do cenário do seed, sem dependência do banco: os specs importam daqui.

/** Nomes do cenário; os specs usam os mesmos para achar as coisas na tela. */
export function seedFixture(prefix: string) {
  return {
    creator: {
      email: `${prefix}@teste.dev`,
      name: 'Marina Costa',
      company: prefix === 'dev' ? 'Estúdio Lumen' : `Estúdio Lumen (${prefix})`,
    },
    admin: {
      email: `${prefix}-admin@teste.dev`,
      name: 'Gabriel Admin',
      company: prefix === 'dev' ? 'Outra Marca' : `Outra Marca (${prefix})`,
    },
    own: 'estudio.lumen',
    ownLinkedin: 'estudio-lumen',
    /** Perfil da conta própria (bio com várias linhas e uma menção, como no Instagram). */
    ownProfile: {
      bio: 'Fotografia e design em SP\nParceria com @studio.norte\nAgenda aberta',
      externalUrl: 'https://estudiolumen.com.br/links',
      category: 'Criador de conteúdo digital',
    },
    rivals: ['marca.aurora', 'studio.norte'] as const,
    reference: 'ref.criativa',
    /** Pesquisa do dia: títulos das 3 ideias de hoje e de ontem (a 1ª de hoje tem o card do pipeline). */
    research: {
      today: ['Dev monta agente que edita vídeo sozinho', 'Ferramenta gratuita gera legenda em 20 idiomas', 'Modelo local roda no celular'],
      yesterday: ['Template de carrossel que viralizou no X', 'Repo novo automatiza o calendário de posts', 'Nova API de voz sem custo'],
    },
    otherOwn: 'outra.marca',
    cards: {
      dragMe: 'Três erros na primeira consulta',
      fromResearch: 'Agente de vídeo da pesquisa',
      otherCompany: 'Pauta da outra marca',
      // A — ciclo de aprendizado: card sem edição há 10 dias e card publicado medido.
      stale: 'Roteiro esquecido',
      published: 'Bastidores do estúdio',
      // E — carrossel desenhado: card com imagens geradas (render de exemplo).
      rendered: 'Carrossel desenhado',
    },
  }
}

export type SeedFixture = ReturnType<typeof seedFixture>

export type PostSpec = {
  daysAgo: number
  format: 'reel' | 'carousel'
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
}

/** Horas a mais (antes) no `posted_at` do post `i`: espalha os horários (mapa de calor). */
export const postedHoursOffset = (i: number) => (i * 5) % 14

/** Métricas "normais" em torno de `base`, com curtidas nulas a cada 5 posts (curtidas ocultas). */
export function metrics(i: number, views: number | null, hideLikes: boolean): Omit<PostSpec, 'daysAgo' | 'format'> {
  return {
    views,
    likes: hideLikes || views === null ? null : Math.round(views * 0.06),
    comments: views === null ? null : Math.round(views * 0.004) + (i % 7),
    shares: i % 3 === 0 || views === null ? null : Math.round(views * 0.01),
  }
}

/**
 * Conta própria: 30 posts, um a cada 2 dias (60 → 2 dias atrás). Os 5 primeiros ficam "Sem base";
 * #20 (20 dias) é viral e #25 (10 dias) é hit, ambos com curtidas ocultas; #17 abaixo da média.
 */
export function ownSpecs(): PostSpec[] {
  return Array.from({ length: 30 }, (_, i) => {
    let views: number | null = 8000 + ((i * 937) % 4000)
    if (i === 20) views = 65_000
    if (i === 25) views = 26_000
    if (i === 17) views = 3_000
    if (i === 3) views = null
    return { daysAgo: 60 - 2 * i, format: i % 2 === 0 ? 'reel' : 'carousel', ...metrics(i, views, i % 5 === 0) }
  })
}

/** Rival: 12 posts (40 → 7 dias atrás) com um viral e um hit nos últimos 30 dias. */
export function rivalSpecs(base: number, viral: number, hit: number): PostSpec[] {
  return Array.from({ length: 12 }, (_, i) => {
    let views = base + ((i * 1733) % (base / 2))
    if (i === viral) views = base * 7
    if (i === hit) views = Math.round(base * 2.8)
    return { daysAgo: 40 - 3 * i, format: i % 3 === 0 ? 'carousel' : 'reel', ...metrics(i, views, i === 4) }
  })
}
