import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // O build checa só o app (src): testes e e2e importam pacotes do workspace (`@repo/db`)
  // que não existem no build da Vercel. O `pnpm typecheck` segue no tsconfig.json completo.
  typescript: { tsconfigPath: 'tsconfig.build.json' },
}

export default nextConfig
