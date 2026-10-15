// `pnpm seed:dev`: o mesmo seed do E2E para desenvolvimento local (prefixo `dev`). Recria o
// usuário de teste e o superadmin, imprime as credenciais e grava DEV_USER_EMAIL/DEV_USER_PASSWORD
// (e as do admin) em apps/web/.env.local, que é gitignored. Precisa da stack local de pé.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WEB_DIR, supabaseEnv } from '../apps/web/e2e/env'
import { closeSeedConnection, seed } from '../apps/web/e2e/seed'

/** Troca (ou acrescenta) as chaves no .env.local, mantendo o resto do arquivo. */
function upsertEnv(path: string, values: Record<string, string>) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n') : []
  const rest = lines.filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)))
  while (rest.length > 0 && rest[rest.length - 1] === '') rest.pop()
  const added = Object.entries(values).map(([k, v]) => `${k}=${v}`)
  writeFileSync(path, [...rest, ...added, ''].join('\n'))
}

try {
  const { fixture, creator, admin } = await seed({ prefix: 'dev', ...supabaseEnv() })
  const envPath = join(WEB_DIR, '.env.local')
  upsertEnv(envPath, {
    DEV_USER_EMAIL: creator.email,
    DEV_USER_PASSWORD: creator.password,
    DEV_ADMIN_EMAIL: admin.email,
    DEV_ADMIN_PASSWORD: admin.password,
  })
  console.log(`Seed de desenvolvimento pronto (${fixture.creator.company}: @${fixture.own}, 2 rivais, 2 subreddits).`)
  console.log(`  Usuário:    ${creator.email} / ${creator.password}`)
  console.log(`  Superadmin: ${admin.email} / ${admin.password} (company ${fixture.admin.company})`)
  console.log(`  Gravado em ${envPath} (gitignored).`)
} finally {
  await closeSeedConnection()
}
