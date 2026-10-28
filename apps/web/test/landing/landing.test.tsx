import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FinalCta } from '../../src/components/landing/FinalCta'
import { Hero } from '../../src/components/landing/Hero'
import { LandingNav } from '../../src/components/landing/LandingNav'

const nav = () => within(screen.getByRole('banner'))

describe('Landing', () => {
  it('deslogado: Entrar e Começar grátis na nav, cadastro nos CTAs', () => {
    render(
      <>
        <LandingNav signedIn={false} />
        <Hero signedIn={false} />
        <FinalCta signedIn={false} />
      </>,
    )
    expect(nav().getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login')
    expect(nav().getByRole('link', { name: 'Começar grátis' })).toHaveAttribute('href', '/cadastro')
    expect(nav().queryByRole('link', { name: 'Abrir o app' })).toBeNull()
    expect(screen.getAllByRole('link', { name: /Começar grátis|Criar conta grátis/ }).every((a) => a.getAttribute('href') === '/cadastro')).toBe(true)
    expect(screen.getByRole('link', { name: 'Conectar conta' })).toHaveAttribute('href', '/cadastro')
    expect(screen.getByText('7 dias grátis · sem cartão de crédito')).toBeInTheDocument()
  })

  it('logado: só Abrir o app, que leva ao /dashboard', () => {
    render(
      <>
        <LandingNav signedIn />
        <Hero signedIn />
        <FinalCta signedIn />
      </>,
    )
    expect(nav().queryByRole('link', { name: 'Entrar' })).toBeNull()
    expect(nav().queryByRole('link', { name: 'Começar grátis' })).toBeNull()
    const open = screen.getAllByRole('link', { name: 'Abrir o app' })
    expect(open).toHaveLength(3)
    for (const a of open) expect(a).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: 'Conectar conta' })).toHaveAttribute('href', '/conexoes')
    expect(screen.queryByText('7 dias grátis · sem cartão de crédito')).toBeNull()
  })
})
