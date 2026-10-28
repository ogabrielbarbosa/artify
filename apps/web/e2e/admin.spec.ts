import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('admin') })

// Review Focus 1: o superadmin enxerga todas as companies pela RLS; as telas filtram pela do workspace.
test('superadmin entra como outra company, vê só os dados dela e sai pelo banner', async ({ page }) => {
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Admin', level: 1 })).toBeVisible()
  await page.getByLabel('Buscar company').fill(f.creator.company)
  await page.getByRole('button', { name: `Entrar como ${f.creator.company}`, exact: true }).click()

  // Dentro da company do criador: faixa no topo e o dashboard da conta própria dele.
  await expect(page).toHaveURL('/dashboard')
  const banner = page.getByRole('region', { name: 'Modo superadmin' })
  await expect(banner).toContainText(`Você está vendo ${f.creator.company} como admin`)
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Seguidores · Instagram' })).toContainText('12,4 mil')

  // Biblioteca: só os 30 posts do criador, nada da company do admin.
  await page.goto('/biblioteca?aba=meus')
  await expect(page.getByText(/de 30 posts$/)).toBeVisible()
  await expect(page.getByRole('link', { name: `@${f.own}` }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: `@${f.otherOwn}` })).toHaveCount(0)

  // Pipeline: os cards do criador, não o da outra company.
  await page.goto('/pipeline')
  await expect(page.getByText(f.cards.dragMe)).toBeVisible()
  await expect(page.getByText(f.cards.otherCompany)).toHaveCount(0)

  // Sair pelo banner: volta ao painel e à própria company.
  await page.getByRole('region', { name: 'Modo superadmin' }).getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL('/admin')
  await expect(page.getByRole('region', { name: 'Modo superadmin' })).toHaveCount(0)

  await page.goto('/pipeline')
  await expect(page.getByText(f.cards.otherCompany)).toBeVisible()
  await expect(page.getByText(f.cards.dragMe)).toHaveCount(0)
})
