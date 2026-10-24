import { expect, test } from '@playwright/test'
import { storageStateFor } from './env'

test.use({ storageState: storageStateFor('creator') })

// F — Conexões unificada: abas-rota e os links antigos de /conectar.

test('as quatro abas navegam e marcam a atual', async ({ page }) => {
  await page.goto('/conexoes')
  const tabs = page.getByRole('navigation', { name: 'Conexões' })
  await expect(tabs.getByRole('link', { name: 'Minhas redes' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: 'Minha conta' })).toBeVisible()

  await tabs.getByRole('link', { name: 'Inspiração' }).click()
  await expect(page).toHaveURL('/conexoes/inspiracao')
  await expect(page.getByRole('region', { name: 'Perfis de inspiração' })).toBeVisible()

  await tabs.getByRole('link', { name: 'Assistente' }).click()
  await expect(page).toHaveURL('/conexoes/assistente')
  await expect(page.getByText('Apps conectados', { exact: true }).first()).toBeVisible()

  await tabs.getByRole('link', { name: 'Coletas' }).click()
  await expect(page).toHaveURL('/conexoes/coletas')
  await expect(page.getByRole('region', { name: /Histórico de coletas/ })).toBeVisible()
})

test('/conectar leva à aba Assistente; a sidebar não tem mais "Conectar assistente"', async ({ page }) => {
  await page.goto('/conectar')
  await expect(page).toHaveURL('/conexoes/assistente')
  await expect(page.getByRole('heading', { name: 'Conexões', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Conectar assistente' })).toHaveCount(0)
})

test('/conectar/redes com o returnTo do onboarding chega em Minhas redes com o returnTo intacto', async ({ page }) => {
  await page.goto(`/conectar/redes?returnTo=${encodeURIComponent('/onboarding?passo=7')}`)
  await expect(page).toHaveURL(/\/conexoes\?returnTo=%2Fonboarding%3Fpasso%3D7$/)
  // O botão de conectar leva o returnTo para a api (sem seguir o OAuth: a navegação para a rede é abortada).
  await page.route(/instagram\.com/, (r) => r.abort())
  const start = page.waitForRequest((r) => r.url().endsWith('/v1/connections/instagram/start') && r.method() === 'POST')
  // O seed tem conta própria nas duas redes (modo limitado): o botão é o do cartão.
  await page.getByRole('button', { name: 'Conectar com Instagram' }).click()
  expect((await start).postDataJSON()).toEqual({ returnTo: '/onboarding?passo=7' })
})
