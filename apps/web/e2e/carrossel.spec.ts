import { expect, test } from '@playwright/test'
import { adminSql } from '@repo/db/testing'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')
test.use({ storageState: storageStateFor('creator') })

/** E — carrossel desenhado: sem workers o job fica na fila; o E2E confere o estado "na fila". */
test('Gerar de novo deixa o render na fila', async ({ page }) => {
  await page.goto('/pipeline')
  await page.getByRole('heading', { name: f.cards.rendered }).click()
  const section = page.getByRole('region', { name: 'Imagens' })
  await expect(section.getByRole('button', { name: 'Gerar de novo' })).toBeEnabled()
  await section.getByRole('button', { name: 'Gerar de novo' }).click()
  await expect(section.getByRole('button', { name: /^Gerando 0\/2/ })).toBeVisible()
})

test('Perguntas do público: aparecem e "Descartar" tira das Abertas', async ({ page }) => {
  const [own] = await adminSql<{ id: string; company_id: string }[]>`
    select a.id, a.company_id from account a
    join company_user cu on cu.company_id = a.company_id and cu.role = 'owner'
    join profile p on p.id = cu.profile_id and p.email = ${f.creator.email}
    where a.platform = 'instagram' and a.kind = 'own'`
  await adminSql`
    insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
      token_ciphertext, expires_at, origin)
    values (${own!.company_id}, 'instagram', ${own!.id}, 'e2e-comments', ${f.own}, ${['instagram_business_manage_comments']},
      'v1.e2e', now() + interval '50 days', 'web')
    on conflict (company_id, platform) do update set status = 'active', scopes = excluded.scopes, expires_at = excluded.expires_at`
  try {
    await page.goto('/biblioteca?aba=pesquisa')
    const panel = page.getByRole('region', { name: 'Perguntas do seu público' })
    await expect(panel.getByText('Como conectar o Claude no WhatsApp?')).toBeVisible()
    await expect(panel.getByText('Conteúdo muito bom')).toHaveCount(0)
    const row = panel.getByRole('listitem').filter({ hasText: 'Isso não funciona no plano grátis' })
    await row.getByRole('button', { name: 'Descartar' }).click()
    await expect(panel.getByText('Isso não funciona no plano grátis')).toHaveCount(0)
  } finally {
    // Os outros specs esperam o Instagram desconectado.
    await adminSql`delete from platform_connection where company_id = ${own!.company_id} and platform = 'instagram'`
  }
})
