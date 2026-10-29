import { devices, expect, test, type Page } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

// iPhone 13 no Chromium (sem o `defaultBrowserType`, que não vale dentro do arquivo): toque e `pointer: coarse`.
const { defaultBrowserType, ...iphone } = devices['iPhone 13']
void defaultBrowserType
test.use({ ...iphone, storageState: storageStateFor('creator') })

/** Nem a página nem o `<main>` (o único que rola no shell) passam da largura da tela. */
async function expectNoHorizontalScroll(page: Page) {
  const widths = await page.evaluate(() => {
    const main = document.querySelector('main')
    return {
      doc: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    }
  })
  expect(widths.doc).toBeLessThanOrEqual(widths.viewport)
  expect(widths.main).toBeLessThanOrEqual(0)
}

const ROUTES = [
  { path: '/dashboard', title: 'Dashboard' },
  { path: '/biblioteca', title: 'Meus posts' },
  { path: '/biblioteca?vista=tabela', title: 'Meus posts' },
  { path: '/base?aba=pesquisa', title: 'Base de conhecimento' },
  { path: '/base?aba=perfis', title: 'Base de conhecimento' },
  { path: '/base?aba=conteudos&vista=tabela', title: 'Base de conhecimento' },
  { path: '/base?aba=artigos', title: 'Base de conhecimento' },
  { path: '/pipeline', title: 'Pipeline' },
  { path: '/conexoes', title: 'Conexões' },
  { path: '/conexoes/assistente', title: 'Conexões' },
  { path: '/conexoes/coletas', title: 'Conexões' },
  { path: '/configuracoes', title: 'Configurações' },
]

test('celular: barra inferior navega e nenhuma página tem rolagem horizontal', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Dashboard', 'Posts', 'Base', 'Pipeline', 'Conexões']) {
    await expect(nav.getByRole('link', { name })).toBeVisible()
  }
  await nav.getByRole('link', { name: 'Pipeline' }).click()
  await expect(page).toHaveURL('/pipeline')
  await expect(nav.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page')

  // Configurações sai do menu da conta (no desktop fica no rodapé da barra lateral).
  await page.getByRole('button', { name: 'Menu da conta' }).click()
  await page.getByRole('menuitem', { name: 'Configurações' }).click()
  await expect(page).toHaveURL('/configuracoes')

  for (const route of ROUTES) {
    await page.goto(route.path)
    await expect(page.getByRole('heading', { name: route.title, level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
  }

  // Coletas no celular: cartões, não a tabela.
  await page.goto('/conexoes/coletas')
  await expect(page.getByRole('table')).toHaveCount(0)

  // Detalhe de um post (primeiro card da Biblioteca).
  await page.goto('/biblioteca?aba=meus')
  await page.getByRole('article').first().getByRole('link').first().click()
  await expect(page).toHaveURL(/\/biblioteca\/post\//)
  await expect(page.getByRole('button', { name: 'Criar card a partir deste post' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expectNoHorizontalScroll(page)
})

test('celular: "Mover para…" leva o card de coluna sem arrastar', async ({ page }) => {
  const title = f.cards.fromResearch
  const column = (name: string) => page.getByRole('region', { name, exact: true })
  const card = (name: string) => column(name).getByRole('listitem').filter({ hasText: title })
  const moveTo = async (status: string) => {
    const moved = page.waitForResponse((r) => r.url().includes('/move') && r.request().method() === 'POST')
    await page.getByRole('button', { name: `Mover ${title}` }).click()
    await page.getByRole('menuitem', { name: status }).click()
    expect((await moved).ok()).toBe(true)
  }

  await page.goto('/pipeline')
  await expect(card('Ideia')).toBeVisible()
  await moveTo('Roteiro')
  await expect(card('Roteiro')).toHaveCount(1)
  await expect(card('Ideia')).toHaveCount(0)
  // O menu não abre o card.
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // De volta (o seed é o mesmo para os outros specs).
  await moveTo('Ideia')
  await expect(card('Ideia')).toHaveCount(1)
})

test('celular: editor de carrossel em tela cheia, sem a barra inferior e sem zoom', async ({ page }) => {
  await page.goto('/pipeline')
  const card = page.getByRole('region', { name: 'Ideia', exact: true }).getByRole('listitem').filter({ hasText: f.cards.fromResearch })
  await card.getByRole('link', { name: 'Abrir editor' }).click()
  await expect(page).toHaveURL(/\/carrosseis\//)
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0)
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /maximum-scale=1/)
})

test('PWA: manifest, cor do tema e ícones', async ({ page, request }) => {
  await page.goto('/dashboard')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#09090b')
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/)

  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/dashboard' })
  for (const icon of manifest.icons as { src: string }[]) {
    const res = await request.get(icon.src)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toBe('image/png')
  }
})
