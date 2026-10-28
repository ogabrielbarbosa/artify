import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'
import { ownSpecs, postedHoursOffset, seedFixture } from './fixture'

const f = seedFixture('e2e')

/** Soma das curtidas da conta própria nos últimos 30 dias (o período padrão), ignorando as nulas. */
function ownLikesLast30Days(): number {
  return ownSpecs()
    .filter((s, i) => s.daysAgo * 24 + postedHoursOffset(i) < 30 * 24)
    .reduce((sum, s) => sum + (s.likes ?? 0), 0)
}

test.use({ storageState: storageStateFor('creator') })

test('dashboard com seed mostra indicadores, gráficos e o "—" de curtidas ocultas', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()

  // Indicadores: último snapshot de seguidores (12.000 + 9 × 48) e somas do período.
  await expect(page.getByRole('group', { name: 'Seguidores · Instagram' })).toContainText('12,4 mil')
  for (const name of ['Views no período', 'Curtidas no período', 'Comentários no período']) {
    await expect(page.getByRole('group', { name })).toContainText(/\d/)
  }
  // Curtidas: soma exata do seed; as ocultas (nulas) não contam como 0 nem zeram a soma.
  const likes = ownLikesLast30Days()
  expect(likes).toBeLessThan(10_000) // abaixo de 10 mil o valor aparece inteiro, sem "mil"
  await expect(page.getByRole('group', { name: 'Curtidas no período' })).toContainText(likes.toLocaleString('pt-BR'))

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

  // Pesquisa do dia: as 3 primeiras ideias de hoje e o link para a aba.
  const research = page.getByRole('region', { name: 'Pesquisa do dia' })
  for (const title of f.research.today) await expect(research.getByText(title, { exact: true })).toBeVisible()
  await expect(research.getByRole('link', { name: /Ver todos/ })).toHaveAttribute('href', '/biblioteca?aba=pesquisa')
})

test('biblioteca: filtra por perfil de inspiração, abre detalhe e cria card → editor aberto na pipeline', async ({ page }) => {
  const [rival, other] = f.rivals
  await page.goto('/biblioteca')
  await expect(page.getByRole('heading', { name: 'Biblioteca', level: 1 })).toBeVisible()
  await page.getByRole('tab', { name: 'Perfis de inspiração' }).click()
  await expect(page).toHaveURL(/aba=inspiracao/)

  await page.getByRole('button', { name: /^Conta/ }).click()
  await page.getByRole('menuitemradio', { name: `@${rival}` }).click()
  await expect(page).toHaveURL(/conta=/)

  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(12)
  await expect(page.getByText(/de 12 posts$/)).toBeVisible()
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

test('curtidas ocultas: "—" com a dica no card, na tabela e no detalhe, nunca 0', async ({ page }) => {
  // O viral da conta própria (#20, 65 mil views) tem curtidas nulas.
  await page.goto('/biblioteca?aba=meus')
  await expect(page.getByRole('heading', { name: 'Biblioteca', level: 1 })).toBeVisible()
  const card = page.getByRole('article').filter({ has: page.getByRole('group', { name: 'Views' }).filter({ hasText: '65 mil' }) })
  await expect(card).toHaveCount(1)
  const cardLikes = card.getByRole('group', { name: 'Curtidas' })
  await expect(cardLikes).toHaveText('—')
  await cardLikes.getByText('—').hover()
  await expect(page.getByRole('tooltip')).toHaveText('Curtidas ocultas pela conta')

  // Tabela: a coluna Curtidas da mesma linha.
  await page.goto('/biblioteca?aba=meus&vista=tabela')
  const headers = page.getByRole('columnheader')
  await expect(headers.first()).toBeVisible()
  const likesCol = (await headers.allInnerTexts()).findIndex((t) => t.trim() === 'Curtidas')
  expect(likesCol).toBeGreaterThan(0)
  const row = page.getByRole('row').filter({ hasText: '65 mil' })
  await expect(row).toHaveCount(1)
  const cell = row.getByRole('cell').nth(likesCol)
  await expect(cell).toHaveText('—')
  await page.mouse.move(0, 0)
  await cell.getByText('—').hover()
  await expect(page.getByRole('tooltip')).toHaveText('Curtidas ocultas pela conta')

  // Detalhe do post.
  await row.getByRole('link', { name: `@${f.own}` }).click()
  await expect(page).toHaveURL(/\/biblioteca\/post\//)
  const detailLikes = page
    .locator('dl > div')
    .filter({ has: page.getByRole('term').filter({ hasText: 'Curtidas' }) })
    .getByRole('definition')
    .first()
  await expect(detailLikes).toHaveText('—')
  await detailLikes.getByText('—').hover()
  await expect(page.getByRole('tooltip')).toHaveText('Curtidas ocultas pela conta')
})

test('biblioteca (grade): ⋯ → Selecionar abre o modo seleção, clique no card marca, Esc sai', async ({ page }) => {
  await page.goto('/biblioteca?aba=meus')
  const cards = page.getByRole('article')
  await expect(cards.first()).toBeVisible()
  await expect(cards.first().getByRole('checkbox')).toHaveCount(0)

  // O ⋯ só aparece no hover.
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Mais ações' }).click()
  await page.getByRole('menuitem', { name: 'Selecionar' }).click()
  const bar = page.getByRole('region', { name: 'Seleção' })
  await expect(bar).toContainText('1 selecionado')

  // No modo seleção o clique marca o card em vez de abrir o post.
  await cards.nth(1).click()
  await expect(bar).toContainText('2 selecionados')
  await expect(page).toHaveURL(/\/biblioteca\?/)
  await expect(cards.nth(1).getByRole('button', { name: /Selecionar post/ })).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
})

test('biblioteca abre na aba Pesquisa do dia com as ideias de hoje do seed', async ({ page }) => {
  await page.goto('/biblioteca')
  await expect(page.getByRole('heading', { name: 'Biblioteca', level: 1 })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Pesquisa do dia' })).toHaveAttribute('aria-selected', 'true')

  for (const title of f.research.today) await expect(page.getByRole('article', { name: title })).toBeVisible()
  await expect(page.getByRole('article', { name: f.research.yesterday[0] })).toHaveCount(0)
  await expect(page.getByText('Hoje', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Fontes:/)).toContainText('→ 3 ideias')
  // Fonte externa da ideia: o repo do GitHub do seed.
  const first = page.getByRole('article', { name: f.research.today[0] })
  await expect(first.getByRole('link', { name: /seed\/repo-0-0/ })).toHaveAttribute('href', 'https://github.com/seed/repo-0-0')
})

test('pesquisa do dia: ← vai para ontem e → volta para hoje', async ({ page }) => {
  await page.goto('/biblioteca?aba=pesquisa')
  await expect(page.getByRole('article', { name: f.research.today[0] })).toBeVisible()

  await page.getByRole('button', { name: 'Dia anterior' }).click()
  await expect(page).toHaveURL(/dia=\d{4}-\d{2}-\d{2}/)
  await expect(page.getByText('Ontem', { exact: true })).toBeVisible()
  for (const title of f.research.yesterday) await expect(page.getByRole('article', { name: title })).toBeVisible()
  await expect(page.getByRole('article', { name: f.research.today[0] })).toHaveCount(0)

  await page.getByRole('button', { name: 'Próximo dia' }).click()
  await expect(page.getByRole('article', { name: f.research.today[1] })).toBeVisible()
})

test('pesquisa do dia: "Criar card" leva ao pipeline com o card e a ideia no editor', async ({ page }) => {
  await page.goto('/biblioteca?aba=pesquisa')
  const idea = page.getByRole('article', { name: f.research.today[1] })
  await idea.getByRole('button', { name: 'Criar card' }).click()

  const dialog = page.getByRole('dialog', { name: 'Criar card' })
  await dialog.getByRole('radio', { name: 'Reel' }).check()
  await dialog.getByRole('button', { name: 'Criar card' }).click()

  await expect(page).toHaveURL(/\/pipeline\?card=[0-9a-f-]{36}/)
  const editor = page.getByRole('dialog', { name: f.research.today[1] })
  await expect(editor).toBeVisible()
  await expect(editor.getByText('Pesquisa do dia')).toBeVisible()
  await expect(editor.getByText('Por que é um vídeo')).toBeVisible()
  await expect(editor.getByText('Mostrar o antes e depois em 30 segundos.')).toBeVisible()
})

test('pesquisa do dia: "Pesquisar agora" enfileira o job e o botão fica em "Pesquisando…"', async ({ page }) => {
  await page.goto('/biblioteca?aba=pesquisa')
  await page.getByRole('button', { name: 'Pesquisar agora' }).click()
  // Sem workers o job fica na fila.
  await expect(page.getByRole('button', { name: 'Pesquisando…' })).toBeDisabled()
})
