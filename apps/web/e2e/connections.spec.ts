import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('creator') })

test('Conexões: Minha conta tem um bloco por rede e "Sincronizar perfil" põe o sync_profile na fila', async ({ page }) => {
  await page.goto('/conexoes')
  await expect(page.getByRole('heading', { name: 'Conexões', level: 1 })).toBeVisible()

  const section = page.getByRole('region', { name: 'Minha conta' })
  const instagram = section.getByRole('group', { name: 'Instagram' })
  const linkedin = section.getByRole('group', { name: 'LinkedIn' })
  await expect(instagram.getByText(`@${f.own}`, { exact: true })).toBeVisible()
  await expect(linkedin.getByText(`in/${f.ownLinkedin}`, { exact: true })).toBeVisible()
  // O LinkedIn mostra o perfil no próprio bloco; com as duas redes ligadas não oferece "Conectar".
  await expect(linkedin.getByRole('link', { name: /Abrir no LinkedIn/ })).toBeVisible()
  await expect(section.getByRole('button', { name: /^Conectar / })).toHaveCount(0)

  // O cartão do perfil do Instagram abre no hover do avatar (a linha é só o resumo).
  await instagram.getByRole('button', { name: `Ver perfil de @${f.own}` }).hover()
  await expect(page.getByRole('img', { name: 'Conta verificada' })).toBeVisible()
  await expect(page.getByText(f.ownProfile.category)).toBeVisible()
  // Último snapshot do seed: 12.000 + 9 × 48 seguidores, 310 seguindo, 129 posts.
  await expect(page.getByRole('list', { name: 'Números do perfil' })).toHaveText(
    /129 posts\s*12,4 mil seguidores\s*310 seguindo/,
  )
  // Bio com as quebras de linha e a menção como link.
  await expect(page.getByText(/Fotografia e design em SP/)).toBeVisible()
  await expect(page.getByTestId('profile-bio').getByRole('link', { name: '@studio.norte' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/studio.norte/',
  )
  await expect(page.getByRole('link', { name: 'estudiolumen.com.br/links' })).toHaveAttribute('target', '_blank')
  await page.mouse.move(0, 0)

  await instagram.getByRole('button', { name: 'Sincronizar perfil' }).click()

  // Sem workers o job fica na fila: o histórico mostra o sync_profile da conta.
  const history = page.getByRole('region', { name: /Histórico de coletas/ })
  const row = history.getByRole('row').filter({ hasText: 'Atualização do perfil' })
  await expect(row).toContainText(`@${f.own}`)
  await expect(row).toContainText('Na fila')
})

test('Conexões: cada rival é um cartão por pessoa, com "+ LinkedIn" para a rede que falta', async ({ page }) => {
  await page.goto('/conexoes')
  const person = page.getByRole('article', { name: 'Marca Aurora' })
  await expect(person.getByText(`@${f.rivals[0]}`, { exact: true })).toBeVisible()
  await expect(person.getByRole('button', { name: '+ LinkedIn' })).toBeVisible()
  await expect(person.getByRole('button', { name: '+ Instagram' })).toHaveCount(0)

  await person.getByRole('button', { name: '+ LinkedIn' }).click()
  await expect(person.getByLabel('Link do LinkedIn')).toBeVisible()
})
