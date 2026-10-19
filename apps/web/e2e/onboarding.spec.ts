import { expect, test } from '@playwright/test'

// Sem sessão salva: o spec cadastra um usuário novo (e-mail `e2e-…`, apagado no próximo seed).
test('cadastro → onboarding (own + rival + subreddit) → dashboard mostra coleta inicial', async ({ page }) => {
  const stamp = Date.now().toString(36)
  const handle = `e2e_own_${stamp}`

  await page.goto('/cadastro')
  await page.getByLabel('Nome', { exact: true }).fill('Pessoa de Teste')
  await page.getByLabel('Nome do projeto ou marca').fill(`Projeto E2E ${stamp}`)
  await page.getByLabel('E-mail').fill(`e2e-signup-${stamp}@teste.dev`)
  await page.getByLabel('Senha', { exact: true }).fill('senha-forte-e2e-123')
  await page.getByRole('button', { name: 'Criar conta' }).click()

  // Passo 1: conta própria.
  await expect(page).toHaveURL(/\/onboarding/)
  await expect(page.getByRole('heading', { name: 'Conecte suas redes' })).toBeVisible()
  await page.getByLabel('@ do seu Instagram').fill(`@${handle}`)
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Passo 2: um rival.
  await expect(page.getByRole('heading', { name: 'Seus perfis de inspiração' })).toBeVisible()
  await page.getByLabel('Adicionar perfil de inspiração').fill('@rival_e2e')
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Perfis adicionados' })).toContainText('@rival_e2e')
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Passo 3: um subreddit.
  await expect(page.getByRole('heading', { name: 'Subreddits' })).toBeVisible()
  await page.getByLabel('Adicionar subreddit').fill('marketing')
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Subreddits adicionados' })).toContainText('r/marketing')
  await page.getByRole('button', { name: 'Concluir' }).click()

  // Dashboard: sem workers a coleta fica na fila, então o banner e o indicador mostram o job ativo.
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  const banner = page.getByRole('region', { name: 'Coleta inicial' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Estamos coletando seus posts')
  await expect(page.getByRole('link', { name: new RegExp(`Coleta inicial @${handle} — Na fila`) })).toBeVisible()
})
