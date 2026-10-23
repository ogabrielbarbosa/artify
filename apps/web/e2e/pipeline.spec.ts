import { expect, test, type Locator, type Page } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('creator') })

const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const cardIn = (col: Locator, title: string) => col.getByRole('listitem').filter({ hasText: title })

test('pipeline: arrasta card para Roteiro e o estado persiste após recarregar', async ({ page }) => {
  await page.goto('/pipeline')
  const idea = column(page, 'Ideia')
  const script = column(page, 'Roteiro')
  const card = cardIn(idea, f.cards.dragMe)
  await expect(card).toBeVisible()
  await expect(cardIn(script, f.cards.dragMe)).toHaveCount(0)

  const from = (await card.boundingBox())!
  const to = (await script.getByRole('list').boundingBox())!
  const moved = page.waitForResponse((r) => r.url().includes('/move') && r.request().method() === 'POST')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  // Passa do limiar de 5 px do MouseSensor e vai em passos até a coluna Roteiro.
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 })
  await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 15 })
  await page.mouse.up()
  expect((await moved).ok()).toBe(true)

  await expect(cardIn(script, f.cards.dragMe)).toBeVisible()
  await expect(cardIn(idea, f.cards.dragMe)).toHaveCount(0)
  // Soltar não abre o editor.
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.reload()
  await expect(cardIn(column(page, 'Roteiro'), f.cards.dragMe)).toBeVisible()
  await expect(cardIn(column(page, 'Ideia'), f.cards.dragMe)).toHaveCount(0)
})

test('pipeline: card do LinkedIn adaptado para o Instagram vira irmão com chip nos dois', async ({ page }) => {
  const title = `Post de LinkedIn ${Date.now()}`
  await page.goto('/pipeline?rede=linkedin&card=novo')
  // O nome do painel passa a ser o título assim que ele é digitado.
  const editor = page.getByRole('dialog').first()
  await expect(editor.getByRole('radiogroup', { name: 'Formato' }).getByRole('radio')).toHaveText(['Texto', 'Imagem', 'Documento', 'Vídeo'])
  await editor.getByLabel('Título').fill(title)
  await expect(editor.getByText('Salvo', { exact: true })).toBeVisible()

  await editor.getByRole('button', { name: 'Mais ações' }).click()
  await page.getByRole('menuitem', { name: 'Adaptar para outra rede' }).click()
  const dialog = page.getByRole('dialog', { name: 'Adaptar para outra rede' })
  await dialog.getByRole('radio', { name: 'Carrossel' }).click()
  await dialog.getByRole('button', { name: 'Adaptar' }).click()

  // O irmão abre no lugar; o editor dele mostra o chip de volta para o LinkedIn.
  const sibling = page.getByRole('dialog', { name: title })
  await expect(sibling.getByRole('button', { name: 'LinkedIn · Ideia' })).toBeVisible()
  await sibling.getByRole('button', { name: 'Fechar' }).click()

  await page.goto('/pipeline')
  const cards = cardIn(column(page, 'Ideia'), title)
  await expect(cards).toHaveCount(2)
  const chips = cards.getByRole('button', { name: /^também no / })
  await expect(chips).toHaveCount(2)
  expect((await chips.allTextContents()).sort()).toEqual(['também no Instagram · Ideia', 'também no LinkedIn · Ideia'])
})

// A — ciclo de aprendizado
test('pipeline: card parado mostra o selo e o publicado mostra o multiplicador', async ({ page }) => {
  await page.goto('/pipeline')
  const stale = cardIn(column(page, 'Roteiro'), f.cards.stale)
  await expect(stale.getByText('parado há 10 d')).toBeVisible()
  const published = cardIn(column(page, 'Publicado'), f.cards.published)
  await expect(published.getByText(/\d+,\d×/)).toBeVisible()
  await expect(published.getByLabel('Views')).toBeVisible()
})
