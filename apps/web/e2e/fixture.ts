// Nomes do cenário do seed, sem dependência do banco: os specs importam daqui.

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
    rivals: ['marca.aurora', 'studio.norte'] as const,
    reference: 'ref.criativa',
    subreddits: ['marketing', 'socialmedia'] as const,
    otherOwn: 'outra.marca',
    cards: {
      dragMe: 'Três erros na primeira consulta',
      otherCompany: 'Pauta da outra marca',
    },
  }
}

export type SeedFixture = ReturnType<typeof seedFixture>
