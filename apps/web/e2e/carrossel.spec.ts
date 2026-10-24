import { expect, test } from '@playwright/test'
import { adminSql } from '@repo/db/testing'
import { storageStateFor } from './env'
import { seedFixture } from './fixture'

const f = seedFixture('e2e')
test.use({ storageState: storageStateFor('creator') })

/** E/H — carrossel desenhado, agora no editor: sem workers o job fica na fila; o E2E confere o estado "na fila". */
test('Gerar de novo (aba Imagens do editor) deixa o render na fila', async ({ page }) => {
  await page.goto('/carrosseis')
  await page.getByRole('link', { name: new RegExp(f.cards.rendered) }).click()
  await page.getByRole('tab', { name: 'Imagens' }).click()
  const section = page.getByRole('region', { name: 'Imagens' })
  await expect(section.getByRole('button', { name: 'Gerar de novo' })).toBeEnabled()
  await section.getByRole('button', { name: 'Gerar de novo' }).click()
  await expect(section.getByRole('button', { name: /^Gerando 0\/2/ })).toBeVisible()
})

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

test('Editor de carrossel: prévia no navegador, escrever um slide e ver de novo depois de recarregar (H)', async ({ page }) => {
  await page.goto('/carrosseis')
  await page.getByRole('link', { name: new RegExp(f.cards.rendered) }).click()
  await expect(page.getByRole('heading', { name: f.cards.rendered })).toBeVisible()
  // A prévia é desenhada no navegador (satori + harfbuzz em WASM): vira um SVG em data URI.
  await expect(page.getByRole('img', { name: 'Prévia do slide 1' })).toHaveAttribute('src', /^data:image\/svg\+xml/, { timeout: 30_000 })
  const title = page.getByLabel('Título do slide 1')
  await title.fill('Capa escrita no E2E')
  await expect(page.getByRole('list', { name: 'Slides' }).getByRole('listitem').first()).toContainText('Capa escrita no E2E')
  await page.waitForResponse((r) => r.url().includes('/slides/') && r.request().method() === 'PATCH')
  await page.reload()
  await expect(page.getByLabel('Título do slide 1')).toHaveValue('Capa escrita no E2E')
})

test('Editor ao vivo: o que o Claude escreve pelo MCP aparece sem recarregar (H)', async ({ page }) => {
  await page.goto('/carrosseis')
  await page.getByRole('link', { name: new RegExp(f.cards.rendered) }).click()
  const strip = page.getByRole('list', { name: 'Slides' })
  await expect(strip.getByRole('listitem')).not.toHaveCount(0)
  // Espera os ids dos slides gravados (o seed não tem) e o canal do Realtime assinar.
  await page.waitForTimeout(1500)
  const [card] = await adminSql<{ id: string; company_id: string; content: { slides: { id: string; title: string; body: string }[] } }[]>`
    select id, company_id, content from pipeline_card where title = ${f.cards.rendered}
      and company_id in (select cu.company_id from company_user cu join profile p on p.id = cu.profile_id where p.email = ${f.creator.email})`
  const slides = card!.content.slides.map((s, i) => (i === 1 ? { ...s, title: 'Escrito pelo Claude agora' } : s))
  // O mesmo que a tool set_carousel_slide grava: o slide e a linha de atividade do MCP.
  await adminSql`update pipeline_card set content = ${adminSql.json({ ...card!.content, slides } as never)} where id = ${card!.id}`
  await adminSql`insert into card_activity (company_id, card_id, slide_id, action, fields, origin, origin_detail)
    values (${card!.company_id}, ${card!.id}, ${slides[1]!.id}, 'slide_set', '{title}', 'mcp', 'Claude')`
  await expect(strip.getByRole('listitem').nth(1)).toContainText('Escrito pelo Claude agora')
  await expect(page.getByText('Claude editando agora')).toBeVisible()
})
