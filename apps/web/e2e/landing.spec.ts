import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'

test('sem sessão, o / é a landing com Entrar e Começar grátis', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: /Descubra o que viraliza/, level: 1 })).toBeVisible()
  const nav = page.getByRole('banner')
  await expect(nav.getByRole('link', { name: 'Abrir o app' })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Entrar' }).click()
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

test.describe('com sessão', () => {
  test.use({ storageState: storageStateFor('creator') })

  test('o / segue sendo a landing, com Abrir o app levando ao dashboard', async ({ page }) => {
    await page.goto('/')
    const nav = page.getByRole('banner')
    await expect(nav.getByRole('link', { name: 'Entrar' })).toHaveCount(0)
    await nav.getByRole('link', { name: 'Abrir o app' }).click()
    await expect(page).toHaveURL('/dashboard')
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  })

  test('com sessão, /login sem next vai ao dashboard', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL('/dashboard')
  })
})
