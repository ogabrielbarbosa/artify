import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')

test.use({ storageState: storageStateFor('creator') })

test('dashboard com seed mostra indicadores, gráficos e o "—" de curtidas ocultas', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()

  // Indicadores: último snapshot de seguidores (12.000 + 9 × 48) e somas do período.
  await expect(page.getByRole('group', { name: 'Seguidores' })).toContainText('12,4 mil')
  for (const name of ['Views no período', 'Curtidas no período', 'Comentários no período']) {
    await expect(page.getByRole('group', { name })).toContainText(/\d/)
  }

  // Gráficos.
  await expect(page.getByRole('img', { name: /Gráfico de seguidores por dia/ })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Gráfico de views por post publicado no período' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Mapa de calor' })).toBeVisible()

  // Top posts: o viral e o hit têm curtidas ocultas → "—" com a dica, nunca 0.
  const top = page.getByRole('region', { name: 'Top posts do período' })
  await expect(top.getByRole('article')).toHaveCount(5)
  const hidden = top.getByRole('group', { name: 'Curtidas' }).filter({ hasText: '—' }).first()
  await expect(hidden).toBeVisible()
  // Hover (não foco programático: o foco rola o <main> e o Radix fecha a dica ao rolar).
  await hidden.getByText('—').hover()
  await expect(page.getByRole('tooltip')).toHaveText('Curtidas ocultas pela conta')

  // Outliers recentes: Viral e Hit, meus e dos rivais.
  const outliers = page.getByRole('region', { name: 'Outliers recentes' })
  await expect(outliers.getByText('Viral').first()).toBeVisible()
  await expect(outliers.getByText(`@${f.rivals[0]}`).first()).toBeVisible()
})

test('biblioteca: filtra por rival, abre detalhe e cria card → editor aberto na pipeline', async ({ page }) => {
  const [rival, other] = f.rivals
  await page.goto('/biblioteca')
  await expect(page.getByRole('heading', { name: 'Biblioteca', level: 1 })).toBeVisible()
  await page.getByRole('tab', { name: 'Rivais' }).click()
  await expect(page).toHaveURL(/aba=rivais/)

  await page.getByRole('button', { name: /^Conta/ }).click()
  await page.getByRole('menuitemradio', { name: `@${rival}` }).click()
  await expect(page).toHaveURL(/conta=/)

  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(12)
  await expect(page.getByText('12 posts', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: `@${other}` })).toHaveCount(0)

  // O mais recente do rival (#11, tema "Rotina de conteúdo em 30 minutos").
  await cards.first().getByRole('link', { name: `@${rival}` }).click()
  await expect(page).toHaveURL(/\/biblioteca\/post\//)
  await expect(page.getByText('Rotina de conteúdo em 30 minutos').first()).toBeVisible()

  await page.getByRole('button', { name: 'Criar card a partir deste post' }).click()
  await expect(page).toHaveURL(/\/pipeline\?card=[0-9a-f-]{36}/)
  const editor = page.getByRole('dialog', { name: 'Rotina de conteúdo em 30 minutos' })
  await expect(editor).toBeVisible()
  await expect(editor.getByRole('navigation', { name: 'Caminho' })).toContainText('Ideia')
  await expect(editor.getByRole('navigation', { name: 'Caminho' })).toContainText('Card')
})
