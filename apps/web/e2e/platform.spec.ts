import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'

test.use({ storageState: storageStateFor('creator') })

test('seletor de rede: Todas mostra um cartão de audiência por rede; LinkedIn mostra um; a URL leva rede ao navegar', async ({ page }) => {
  await page.goto('/dashboard')
  // No Dashboard a rede fica no popover de Filtros, junto da conta.
  await page.getByRole('button', { name: /Filtros do dashboard/ }).click()
  const rede = page.getByRole('radiogroup', { name: 'Rede' })
  await expect(rede).toBeVisible()
  await expect(rede.getByRole('radio')).toHaveText(['Todas', 'Instagram', 'LinkedIn'])

  // Todas: Instagram + LinkedIn + total.
  await expect(page.getByRole('group', { name: 'Seguidores · Instagram' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Seguidores · LinkedIn' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Seguidores · Total' })).toBeVisible()
  await expect(page.getByRole('group', { name: /^Seguidores · (Instagram|LinkedIn)$/ })).toHaveCount(2)

  await rede.getByRole('radio', { name: 'LinkedIn' }).click()
  await expect(page).toHaveURL(/[?&]rede=linkedin/)
  await expect(page.getByRole('group', { name: 'Seguidores', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: /^Seguidores/ })).toHaveCount(1)
  await expect(page.getByRole('group', { name: 'Engajamento no período' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Views no período' })).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Biblioteca' }).click()
  await expect(page).toHaveURL(/\/biblioteca\?.*rede=linkedin/)
  // A Biblioteca abre na Pesquisa do dia; a rede segue na URL ao ir para os posts.
  await page.getByRole('tab', { name: 'Meus posts' }).click()
  // Na Biblioteca a rede é um filtro do popover: aparece como etiqueta aplicada.
  await expect(page.getByRole('list', { name: 'Filtros aplicados' }).getByText('LinkedIn')).toBeVisible()

  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Pipeline' }).click()
  await expect(page).toHaveURL(/\/pipeline\?.*rede=linkedin/)

  // Voltar para Todas tira o parâmetro.
  await page.getByRole('radio', { name: 'Todas' }).click()
  await expect(page).not.toHaveURL(/rede=/)
})
