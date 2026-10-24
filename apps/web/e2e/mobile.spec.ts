import { expect, test, type Page } from '@playwright/test'
import { storageStateFor } from './env'

test.use({ storageState: storageStateFor('creator'), viewport: { width: 375, height: 812 } })

/** Nem a página nem o `<main>` (o único que rola no shell) passam da largura da tela. */
async function expectNoHorizontalScroll(page: Page) {
  const widths = await page.evaluate(() => {
    const main = document.querySelector('main')
    return {
      doc: document.documentElement.scrollWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    }
  })
  expect(widths.doc).toBeLessThanOrEqual(375)
  expect(widths.main).toBeLessThanOrEqual(0)
}

const ROUTES = [
  { path: '/', title: 'Dashboard' },
  { path: '/biblioteca', title: 'Biblioteca' },
  { path: '/biblioteca?aba=meus', title: 'Biblioteca' },
  { path: '/biblioteca?aba=inspiracao&vista=tabela', title: 'Biblioteca' },
  { path: '/biblioteca?aba=pesquisa', title: 'Biblioteca' },
  { path: '/pipeline', title: 'Pipeline' },
  { path: '/conexoes', title: 'Conexões' },
  { path: '/conexoes/inspiracao', title: 'Conexões' },
  { path: '/conexoes/assistente', title: 'Conexões' },
  { path: '/conexoes/coletas', title: 'Conexões' },
  { path: '/configuracoes', title: 'Configurações' },
]

test('mobile 375px: menu do topo abre e nenhuma página tem rolagem horizontal', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()

  // Menu do topo: abre, navega e fecha.
  await page.getByRole('button', { name: 'Abrir menu' }).click()
  const nav = page.getByRole('navigation', { name: 'Principal' })
  await expect(nav).toBeVisible()
  for (const name of ['Dashboard', 'Biblioteca', 'Pipeline', 'Conexões']) {
    await expect(nav.getByRole('link', { name })).toBeVisible()
  }
  await nav.getByRole('link', { name: 'Pipeline' }).click()
  await expect(page).toHaveURL('/pipeline')
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0)

  for (const route of ROUTES) {
    await page.goto(route.path)
    await expect(page.getByRole('heading', { name: route.title, level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
  }

  // Detalhe de um post (primeiro card da Biblioteca).
  await page.goto('/biblioteca?aba=meus')
  await page.getByRole('article').first().getByRole('link').first().click()
  await expect(page).toHaveURL(/\/biblioteca\/post\//)
  await expect(page.getByRole('button', { name: 'Criar card a partir deste post' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expectNoHorizontalScroll(page)
})
