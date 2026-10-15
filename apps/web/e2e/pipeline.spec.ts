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
