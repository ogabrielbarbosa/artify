import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // H — prévia do carrossel no navegador: o satori puxa o harfbuzzjs, que no navegador precisa de um
  // `fs` vazio e do `hb.wasm` servido por nós (src/lib/render/harfbuzz-browser.js).
  turbopack: {
    resolveAlias: {
      fs: { browser: './src/lib/render/empty.js' },
      harfbuzzjs: { browser: './src/lib/render/harfbuzz-browser.js' },
    },
  },
  // O build checa só o app (src): testes e e2e importam pacotes do workspace (`@repo/db`)
  // que não existem no build da Vercel. O `pnpm typecheck` segue no tsconfig.json completo.
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  // F — `/conectar` virou abas de Conexões. Temporários (307) por um ciclo; a query (`returnTo`,
  // `rede`, `resultado`) segue junto. A volta do OAuth (`/conectar/redes/retorno`) continua página.
  async redirects() {
    return [
      { source: '/conectar', destination: '/conexoes/assistente', permanent: false },
      { source: '/conectar/redes', destination: '/conexoes', permanent: false },
      // A lista de Carrosséis saiu: o editor (`/carrosseis/<id>`) abre pelo card da pipeline.
      { source: '/carrosseis', destination: '/pipeline', permanent: false },
      { source: '/carrosseis/templates/:path*', destination: '/pipeline', permanent: false },
      // Base de conhecimento (2026-10-29): a Pesquisa do dia e os perfis de inspiração saíram da
      // Biblioteca (agora Meus posts) e de Conexões → Inspiração. A query (`aba`, `conta`, filtros) segue.
      {
        source: '/biblioteca',
        has: [{ type: 'query', key: 'aba', value: '(pesquisa|inspiracao|rivais|referencias|reddit)' }],
        destination: '/base',
        permanent: false,
      },
      { source: '/conexoes/inspiracao', destination: '/base?aba=perfis', permanent: false },
    ]
  },
  // Consentimento OAuth não pode ir num iframe (clickjacking no "Permitir").
  async headers() {
    return [
      {
        source: '/oauth/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}

export default nextConfig
