import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('creator') })

test('Conexões: card do perfil e "Sincronizar perfil" põe o sync_profile na fila', async ({ page }) => {
  await page.goto('/conexoes')
  await expect(page.getByRole('heading', { name: 'Conexões', level: 1 })).toBeVisible()

  const card = page.getByRole('region', { name: 'Minha conta' })
  await expect(card.getByText(`@${f.own}`, { exact: true })).toBeVisible()
  await expect(card.getByRole('img', { name: 'Conta verificada' })).toBeVisible()
  await expect(card.getByText(f.ownProfile.category)).toBeVisible()
  // Último snapshot do seed: 12.000 + 9 × 48 seguidores, 310 seguindo, 129 posts.
  await expect(card.getByRole('list', { name: 'Números do perfil' })).toHaveText(/129 posts\s*12,4 mil seguidores\s*310 seguindo/)
  // Bio com as quebras de linha e a menção como link.
  await expect(card.getByText(/Fotografia e design em SP/)).toBeVisible()
  await expect(card.getByRole('link', { name: '@studio.norte' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/studio.norte/',
  )
  await expect(card.getByRole('link', { name: 'estudiolumen.com.br/links' })).toHaveAttribute('target', '_blank')

  await card.getByRole('button', { name: 'Sincronizar perfil' }).click()

  // Sem workers o job fica na fila: o histórico mostra o sync_profile da conta.
  const history = page.getByRole('region', { name: /Histórico de coletas/ })
  const row = history.getByRole('row').filter({ hasText: 'Atualização do perfil' })
  await expect(row).toContainText(`@${f.own}`)
  await expect(row).toContainText('Na fila')
})
