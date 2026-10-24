import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // O build checa só o app (src): testes e e2e importam pacotes do workspace (`@repo/db`)
  // que não existem no build da Vercel. O `pnpm typecheck` segue no tsconfig.json completo.
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  // F — `/conectar` virou abas de Conexões. Temporários (307) por um ciclo; a query (`returnTo`,
  // `rede`, `resultado`) segue junto. A volta do OAuth (`/conectar/redes/retorno`) continua página.
  async redirects() {
    return [
      { source: '/conectar', destination: '/conexoes/assistente', permanent: false },
      { source: '/conectar/redes', destination: '/conexoes', permanent: false },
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
