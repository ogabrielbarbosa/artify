import { expect, test, type Page } from '@playwright/test'
import { adminSql } from '@repo/db/testing'
import { storageStateFor } from './env'
import { cardRow, claudeWritesBody } from './claude-writes'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')
test.use({ storageState: storageStateFor('creator') })

test('Perguntas do público: aparecem e "Descartar" tira das Abertas', async ({ page }) => {
  const [own] = await adminSql<{ id: string; company_id: string }[]>`
    select a.id, a.company_id from account a
    join company_user cu on cu.company_id = a.company_id and cu.role = 'owner'
    join profile p on p.id = cu.profile_id and p.email = ${f.creator.email}
    where a.platform = 'instagram' and a.kind = 'own'`
  await adminSql`
    insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
      token_ciphertext, expires_at, origin)
    values (${own!.company_id}, 'instagram', ${own!.id}, 'e2e-comments', ${f.own}, ${['instagram_business_manage_comments']},
      'v1.e2e', now() + interval '50 days', 'web')
    on conflict (company_id, platform) do update set status = 'active', scopes = excluded.scopes, expires_at = excluded.expires_at`
  try {
    await page.goto('/biblioteca?aba=pesquisa')
    const panel = page.getByRole('region', { name: 'Perguntas do seu público' })
    await expect(panel.getByText('Como conectar o Claude no WhatsApp?')).toBeVisible()
    await expect(panel.getByText('Conteúdo muito bom')).toHaveCount(0)
    const row = panel.getByRole('listitem').filter({ hasText: 'Isso não funciona no plano grátis' })
    await row.getByRole('button', { name: 'Descartar' }).click()
    await expect(panel.getByText('Isso não funciona no plano grátis')).toHaveCount(0)
  } finally {
    // Os outros specs esperam o Instagram desconectado.
    await adminSql`delete from platform_connection where company_id = ${own!.company_id} and platform = 'instagram'`
  }
})

async function openDeck(page: Page) {
  await page.goto('/pipeline')
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: f.cards.rendered, exact: true }) })
  await card.getByRole('link', { name: 'Abrir editor' }).click()
  await expect(page.getByRole('heading', { name: f.cards.rendered })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Slide atual' })).toBeVisible()
}

test.describe.serial('Editor do formato único', () => {
  test('editar o título do slide 1 salva no banco', async ({ page }) => {
    await openDeck(page)
    const stage = page.getByRole('region', { name: 'Slide atual' })
    await stage.locator('[data-field="title"]').click({ timeout: 30_000 })
    const box = stage.getByRole('textbox', { name: 'Título' })
    await expect(box).toBeVisible()
    await box.press('End')
    await box.pressSequentially(' agora')
    await expect(page.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible({ timeout: 15_000 })
    await expect
      .poll(async () => (await cardRow(f.cards.rendered, f.creator.email)).content.slides[0]!.title, { timeout: 15_000 })
      .toBe('Cinco mitos agora')
  })

  test('Visual: Grafite e Poppins gravam carousel_design', async ({ page }) => {
    await openDeck(page)
    await page.getByRole('button', { name: 'Visual', exact: true }).click()
    const panel = page.getByRole('complementary', { name: 'Visual do carrossel' })
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: 'Grafite' }).click()
    await panel.getByLabel('Título', { exact: true }).selectOption({ label: 'Poppins' })
    await expect
      .poll(async () => (await cardRow(f.cards.rendered, f.creator.email)).carousel_design, { timeout: 15_000 })
      .toMatchObject({ background: '#1F2328', title_font: 'poppins' })
  })

  test('Claude escrevendo: o body novo do slide 2 aparece ao vivo', async ({ page }) => {
    await openDeck(page)
    // Espera o canal do Realtime assinar antes de escrever pelo banco.
    await page.waitForTimeout(2000)
    await claudeWritesBody({ cardTitle: f.cards.rendered, ownerEmail: f.creator.email, slideIndex: 1, body: 'Texto novo do Claude' })
    await expect(page.getByText('Claude escrevendo…')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('region', { name: 'Slide atual' }).getByText('Texto novo do Claude')).toBeVisible({ timeout: 15_000 })
  })

  test('celular 390x844: pontos de navegação visíveis', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDeck(page)
    await expect(page.getByText('Deslize para trocar', { exact: false })).toBeVisible()
    const dots = page.locator('div.md\\:hidden[aria-hidden] > span')
    await expect(dots).toHaveCount(3)
    await expect(dots.first()).toBeVisible()
  })
})
