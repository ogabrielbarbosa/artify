import { expect, test, type Page } from '@playwright/test'
import { adminSql } from '@repo/db/testing'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')
test.use({ storageState: storageStateFor('creator') })

/** PNG 1×1 válido: num card do Instagram o navegador converte para JPEG antes do upload. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const CARD = 'Cinco mitos sobre clareamento'

async function openCard(page: Page) {
  await page.goto('/pipeline')
  await page.getByRole('heading', { name: CARD }).click()
  await expect(page.getByRole('region', { name: 'Mídia' })).toBeVisible()
}

async function upload(page: Page, name: string) {
  await page.getByLabel('Arquivos de mídia').setInputFiles({ name, mimeType: 'image/png', buffer: PNG })
}

test('Minhas redes: os cartões mostram "Conectar" (sem seguir o OAuth)', async ({ page }) => {
  await page.goto('/conexoes')
  await expect(page.getByRole('link', { name: 'Minhas redes' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Conectar com Instagram' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Conectar LinkedIn' })).toBeVisible()
})

test('Mídia e agendamento: imagens viram miniatura e "Agendar" deixa o card agendado', async ({ page }) => {
  const sql = adminSql
  {
    // Conexão do Instagram da conta própria do seed (token falso: sem workers ninguém publica).
    const [own] = await sql<{ id: string; company_id: string }[]>`
      select a.id, a.company_id from account a
      join company_user cu on cu.company_id = a.company_id and cu.role = 'owner'
      join profile p on p.id = cu.profile_id and p.email = ${f.creator.email}
      where a.platform = 'instagram' and a.kind = 'own'`
    await sql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
        token_ciphertext, expires_at, origin)
      values (${own!.company_id}, 'instagram', ${own!.id}, 'e2e', ${f.own}, ${['instagram_business_content_publish']},
        'v1.e2e', now() + interval '50 days', 'web')
      on conflict (company_id, platform) do update set status = 'active', expires_at = excluded.expires_at`

    await openCard(page)
    await upload(page, 'slide-1.png')
    await expect(page.getByAltText('Mídia 1')).toBeVisible()
    await upload(page, 'slide-2.png')
    await expect(page.getByAltText('Mídia 2')).toBeVisible()

    const block = page.getByRole('region', { name: 'Publicação' })
    await block.getByRole('button', { name: /^Agendar/ }).click()
    const when = new Date(Date.now() + 2 * 86_400_000)
    const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
      .format(when)
      .replace(' ', 'T')
    const dateInput = block.getByLabel('Data da publicação')
    if (await dateInput.isVisible()) {
      await dateInput.fill(local)
      await block.getByRole('button', { name: 'Continuar' }).click()
    }
    await page.getByRole('alertdialog').getByRole('button', { name: 'Agendar' }).click()
    await expect(page.getByRole('region', { name: 'Publicação' }).getByTestId('publish-status')).toContainText('Agendado')

    await page.getByRole('dialog', { name: CARD }).getByRole('button', { name: 'Fechar' }).click()
    await expect(page.getByRole('dialog', { name: CARD })).toHaveCount(0)
    await expect(page.getByText(/^Agendado \d\d\/\d\d/).first()).toBeVisible()
  }
})
