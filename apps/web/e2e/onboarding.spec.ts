import { expect, test, type Page } from '@playwright/test'

/** Cadastra um usuário novo (e-mail `e2e-…`, apagado no próximo seed) e passa pelo passo 1. */
async function signUpAndConnect(page: Page, prefix: string) {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const handle = `e2e_${prefix}_${stamp}`

  await page.goto('/cadastro')
  await page.getByLabel('Nome', { exact: true }).fill('Pessoa de Teste')
  await page.getByLabel('Nome do projeto ou marca').fill(`Projeto E2E ${stamp}`)
  await page.getByLabel('E-mail').fill(`e2e-${prefix}-${stamp}@teste.dev`)
  await page.getByLabel('Senha', { exact: true }).fill('senha-forte-e2e-123')
  await page.getByRole('button', { name: 'Criar conta' }).click()

  // Passo 1 (F): os cartões de Minhas redes. O OAuth está disponível (chaves de mentira), mas o E2E
  // não segue a rede: entra pelo modo limitado (@).
  await expect(page).toHaveURL(/\/onboarding\?passo=1$/)
  await expect(page.getByRole('heading', { name: 'Conecte suas redes' })).toBeVisible()
  const instagram = page.getByRole('region', { name: 'Instagram' })
  await expect(instagram.getByRole('button', { name: 'Conectar com Instagram' })).toBeVisible()
  await instagram.getByRole('button', { name: 'Conta pessoal ou sem acesso? Acompanhar pelo @' }).click()
  await instagram.getByLabel('@ do seu Instagram').fill(`@${handle}`)
  await instagram.getByRole('button', { name: 'Acompanhar' }).click()
  await expect(instagram.getByRole('button', { name: `@${handle}`, exact: true })).toBeVisible()
  await expect(instagram.getByText('Limitado')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByRole('heading', { name: 'Seus perfis de inspiração' })).toBeVisible()
  return handle
}

async function fillStep3(page: Page) {
  await expect(page.getByRole('heading', { name: 'Seu negócio' })).toBeVisible()
  await page.getByLabel('Nicho').fill('Marketing para dentistas')
  await page.getByLabel('O que você faz').fill('Ajudo dentistas a lotar a agenda')
  await page.getByLabel('Quem é o seu público').fill('Dentistas com clínica pequena')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByRole('heading', { name: 'Seu conteúdo' })).toBeVisible()
}

test('cadastro → onboarding em 5 passos (pulando o Assistente) → dashboard, checklist e perfil salvo', async ({ page }) => {
  const handle = await signUpAndConnect(page, 'signup')

  // Passo 2: um rival.
  await page.getByLabel('Adicionar perfil de inspiração').fill('@rival_e2e')
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Perfis adicionados' })).toContainText('@rival_e2e')
  await expect(page.getByText('PASSO 2 DE 5')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Passo 3: obrigatórios primeiro.
  await expect(page.getByRole('heading', { name: 'Seu negócio' })).toBeVisible()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByText('Conte o que você faz', { exact: true })).toBeVisible()
  await expect(page.getByText('Descreva seu público', { exact: true })).toBeVisible()
  await fillStep3(page)

  // Passo 4: uma dor e o tom.
  await expect(page.getByText('PASSO 4 DE 5')).toBeVisible()
  await page.getByLabel('Dores do público').fill('Agenda vazia')
  await page.getByLabel('Dores do público').press('Enter')
  await page.getByRole('button', { name: 'Direto', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Passo 5: assistente, ainda sem conexão; pula e vai para a home (o passo de redes saiu: F).
  await expect(page.getByRole('heading', { name: 'Seu assistente' })).toBeVisible()
  await expect(page.getByText('PASSO 5 DE 5')).toBeVisible()
  await expect(page.getByText('Esperando a conexão. Siga o passo a passo acima.')).toBeVisible()
  await page.getByRole('button', { name: 'Pular esta etapa' }).click()

  // Dashboard: sem workers a coleta fica na fila, então o banner e o indicador mostram o job ativo.
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  const banner = page.getByRole('region', { name: 'Coleta inicial' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Estamos coletando seus posts')
  await expect(page.getByRole('link', { name: new RegExp(`Coleta inicial @${handle} — Na fila`) })).toBeVisible()
  // Checklist: perfil feito, assistente pendente; o item leva à aba Assistente de Conexões (F).
  const checklist = page.getByRole('region', { name: 'Deixe tudo pronto' })
  await expect(checklist).toBeVisible()
  await expect(checklist.getByRole('link', { name: 'Perfil de negócio' })).toHaveAttribute('data-done', 'true')
  await checklist.getByRole('link', { name: 'Assistente conectado' }).click()
  await expect(page).toHaveURL('/conexoes/assistente')
  await expect(page.getByText('Apps conectados', { exact: true }).first()).toBeVisible()

  // Configurações → Meu negócio mostra o que foi salvo passo a passo.
  await page.goto('/configuracoes')
  const section = page.locator('#meu-negocio')
  await expect(section.getByLabel('Nicho')).toHaveValue('Marketing para dentistas')
  await expect(section.getByLabel('O que você faz')).toHaveValue('Ajudo dentistas a lotar a agenda')
  await expect(section.getByLabel('Quem é o seu público')).toHaveValue('Dentistas com clínica pequena')
  await expect(section.getByText('Agenda vazia')).toBeVisible()
  await expect(section.getByRole('button', { name: 'Direto', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(section.getByText('Mais detalhes (opcional)')).toBeVisible()
})

test('keeps step and values after reload', async ({ page }) => {
  await signUpAndConnect(page, 'reload')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await fillStep3(page)

  await expect(page).toHaveURL(/\/onboarding\?passo=4$/)
  await page.reload()
  await expect(page).toHaveURL(/\/onboarding\?passo=4$/)
  await expect(page.getByRole('heading', { name: 'Seu conteúdo' })).toBeVisible()

  await page.getByRole('button', { name: 'Voltar' }).click()
  await expect(page.getByRole('heading', { name: 'Seu negócio' })).toBeVisible()
  await expect(page.getByLabel('O que você faz')).toHaveValue('Ajudo dentistas a lotar a agenda')
  await expect(page.getByLabel('Nicho')).toHaveValue('Marketing para dentistas')
  await expect(page.getByLabel('Quem é o seu público')).toHaveValue('Dentistas com clínica pequena')
})
