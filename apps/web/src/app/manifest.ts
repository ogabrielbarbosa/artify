import type { MetadataRoute } from 'next'

/** Cor do fundo do app (`--color-bg`): splash, barra do sistema e `theme-color`. */
const BG = '#09090b'

/** PWA: instala como app (tela cheia), com os ícones gerados em `app/icons/[name]`. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'autor.ai',
    short_name: 'autor.ai',
    description: 'Organize a criação de conteúdo com os seus posts, os dos perfis que te inspiram e a pesquisa do dia.',
    lang: 'pt-BR',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: BG,
    theme_color: BG,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Pipeline', url: '/pipeline' },
      { name: 'Meus posts', url: '/biblioteca' },
      { name: 'Base de conhecimento', url: '/base' },
    ],
  }
}
