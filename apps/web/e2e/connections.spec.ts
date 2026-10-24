import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('creator') })

test('Conexões: Minha conta é uma linha por rede, o nome abre o drawer e "Sincronizar perfil" põe o sync_profile na fila', async ({ page }) => {
  await page.goto('/conexoes')
  await expect(page.getByRole('heading', { name: 'Conexões', level: 1 })).toBeVisible()

  const section = page.getByRole('region', { name: 'Minha conta' })
  const instagram = section.getByRole('list', { name: 'Minha conta no Instagram' })
  const linkedin = section.getByRole('list', { name: 'Minha conta no LinkedIn' })
  await expect(instagram.getByRole('button', { name: `@${f.own}`, exact: true })).toBeVisible()
  await expect(linkedin.getByRole('button', { name: `in/${f.ownLinkedin}`, exact: true })).toBeVisible()
  // A linha é só o resumo: o perfil do LinkedIn não fica aberto. F: sem conexão oficial, as duas contas
  // ficam em modo limitado e cada cartão oferece a conexão.
  await expect(section.getByRole('link', { name: /Abrir no LinkedIn/ })).toHaveCount(0)
  await expect(section.getByRole('region', { name: 'Instagram' }).getByText('Limitado')).toBeVisible()
  await expect(section.getByRole('button', { name: 'Conectar com Instagram' })).toBeVisible()
  await expect(section.getByRole('button', { name: 'Conectar LinkedIn' })).toBeVisible()

  // Clicar no nome do Instagram abre o drawer com o perfil completo.
  await instagram.getByRole('button', { name: `@${f.own}`, exact: true }).click()
  const drawer = page.getByRole('dialog', { name: `@${f.own}` })
  await expect(drawer.getByRole('img', { name: 'Conta verificada' })).toBeVisible()
  await expect(drawer.getByText(f.ownProfile.category)).toBeVisible()
  // Último snapshot do seed: 12.000 + 9 × 48 seguidores, 310 seguindo, 129 posts.
  await expect(drawer.getByRole('list', { name: 'Números do perfil' })).toHaveText(
    /129 posts\s*12,4 mil seguidores\s*310 seguindo/,
  )
  // Bio com as quebras de linha e a menção como link.
  await expect(drawer.getByText(/Fotografia e design em SP/)).toBeVisible()
  await expect(drawer.getByTestId('profile-bio').getByRole('link', { name: '@studio.norte' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/studio.norte/',
  )
  await expect(drawer.getByRole('link', { name: 'estudiolumen.com.br/links' })).toHaveAttribute('target', '_blank')
  await expect(drawer.getByRole('link', { name: /Ver posts na Biblioteca/ })).toHaveAttribute('href', /\/biblioteca\?aba=meus&conta=/)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)

  // O do LinkedIn também: headline, sobre e o link para a rede.
  await linkedin.getByRole('button', { name: `in/${f.ownLinkedin}`, exact: true }).click()
  await expect(page.getByRole('dialog', { name: `in/${f.ownLinkedin}` }).getByRole('link', { name: /Abrir no LinkedIn/ })).toBeVisible()
  await page.keyboard.press('Escape')

  await instagram.getByRole('button', { name: 'Sincronizar perfil' }).click()

  // Sem workers o job fica na fila: a aba Coletas mostra o sync_profile da conta.
  await page.getByRole('navigation', { name: 'Conexões' }).getByRole('link', { name: 'Coletas' }).click()
  await expect(page).toHaveURL('/conexoes/coletas')
  const history = page.getByRole('region', { name: /Histórico de coletas/ })
  const row = history.getByRole('row').filter({ hasText: 'Atualização do perfil' })
  await expect(row).toContainText(`@${f.own}`)
  await expect(row).toContainText('Na fila')
})

test('Conexões: cada perfil de inspiração acompanhado é um cartão por pessoa, com "+ LinkedIn" para a rede que falta', async ({ page }) => {
  await page.goto('/conexoes/inspiracao')
  const person = page.getByRole('article', { name: 'Marca Aurora' })
  await expect(person.getByRole('button', { name: `@${f.rivals[0]}`, exact: true })).toBeVisible()
  await expect(person.getByRole('button', { name: '+ LinkedIn' })).toBeVisible()
  await expect(person.getByRole('button', { name: '+ Instagram' })).toHaveCount(0)

  await person.getByRole('button', { name: '+ LinkedIn' }).click()
  await expect(person.getByLabel('Link do LinkedIn')).toBeVisible()
})

test('Conexões: o perfil só analisado fica em Perfis de inspiração, com Acompanhar', async ({ page }) => {
  await page.goto('/conexoes/inspiracao')
  const section = page.getByRole('region', { name: 'Perfis de inspiração' })
  await expect(page.getByRole('heading', { name: 'Referências' })).toHaveCount(0)
  const analyzed = section.getByRole('list', { name: 'Só posts analisados' })
  await expect(analyzed.getByRole('button', { name: `@${f.reference}`, exact: true })).toBeVisible()
  await expect(analyzed.getByRole('button', { name: `Acompanhar @${f.reference}` })).toBeVisible()
})

test('Conexões: adicionar dois perfis de inspiração pelo drawer', async ({ page }) => {
  await page.goto('/conexoes/inspiracao')
  const section = page.getByRole('region', { name: 'Perfis de inspiração' })
  await section.getByRole('button', { name: 'Adicionar perfis' }).click()

  const drawer = page.getByRole('dialog', { name: 'Adicionar perfis de inspiração' })
  await drawer.getByLabel('Perfil 1').click()
  await page.keyboard.type('@e2e_drawer_a')
  await page.keyboard.press('Enter')
  await page.keyboard.type('@e2e_drawer_b')
  await drawer.getByRole('button', { name: 'Adicionar 2 perfis' }).click()
  await expect(drawer).toHaveCount(0)

  // Sem workers os jobs ficam na fila, mas as contas já aparecem como cartões.
  await expect(section.getByRole('article').filter({ hasText: '@e2e_drawer_a' })).toBeVisible()
  await expect(section.getByRole('article').filter({ hasText: '@e2e_drawer_b' })).toBeVisible()
})

test('Conexões: não tem mais a seção de Subreddits', async ({ page }) => {
  await page.goto('/conexoes/inspiracao')
  await expect(page.getByRole('heading', { name: 'Conexões', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Perfis de inspiração' })).toBeVisible()
  await expect(page.getByText(/subreddit/i)).toHaveCount(0)
})
