import { expect, test } from '@playwright/test'
import { seedFixture } from './fixture'
import { storageStateFor } from './env'

const f = seedFixture('e2e')

test('sem sessão, rota protegida manda para o login com o next', async ({ page }) => {
  await page.goto('/pipeline')
  await expect(page).toHaveURL(/\/login\?next=%2Fpipeline/)
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

test.describe('com sessão', () => {
  test.use({ storageState: storageStateFor('creator') })

  test('a sessão salva abre o app no projeto do seed', async ({ page }) => {
    await page.goto('/configuracoes')
    await expect(page.getByRole('heading', { name: 'Configurações', level: 1 })).toBeVisible()
    await expect(page.getByLabel('Nome do projeto')).toHaveValue(f.creator.company)
  })
})
