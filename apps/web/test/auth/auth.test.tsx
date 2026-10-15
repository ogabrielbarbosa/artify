import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => nav, usePathname: () => '/login' }))

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({ auth }) }))

import { LoginForm } from '../../src/components/auth/LoginForm'
import { RecoverForm } from '../../src/components/auth/RecoverForm'
import { SignupForm } from '../../src/components/auth/SignupForm'

afterEach(() => {
  vi.resetAllMocks()
})

describe('LoginForm', () => {
  it('login com erro mostra "E-mail ou senha incorretos"', async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials', status: 400 }),
    })
    render(<LoginForm next="/" />)

    await userEvent.type(screen.getByLabelText('E-mail'), 'gabriel@clinicasorriso.com.br')
    await userEvent.type(screen.getByLabelText('Senha'), 'errada123')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos')
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'gabriel@clinicasorriso.com.br',
      password: 'errada123',
    })
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it.each([
    ['email_not_confirmed', 400, 'Confirme seu e-mail para entrar'],
    ['over_request_rate_limit', 429, 'Não foi possível entrar agora'],
    ['validation_failed', 400, 'Não foi possível entrar agora'],
  ])('erro %s mostra a mensagem certa', async (code, status, text) => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: Object.assign(new Error(code), { code, status }),
    })
    render(<LoginForm next="/" />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Senha'), 'x1234567')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(screen.queryByText('E-mail ou senha incorretos')).not.toBeInTheDocument()
  })

  it('sucesso vai para o next', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null })
    render(<LoginForm next="/pipeline?card=1" />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Senha'), 'certa1234')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/pipeline?card=1'))
  })
})

describe('SignupForm', () => {
  it('cadastro envia name e company_name nos metadados', async () => {
    auth.signUp.mockResolvedValue({ data: { session: {}, user: { id: 'u' } }, error: null })
    render(<SignupForm />)

    await userEvent.type(screen.getByLabelText('Nome'), 'Gabriel Barbosa')
    await userEvent.type(screen.getByLabelText(/Nome do projeto ou marca/), 'Clínica Sorriso')
    await userEvent.type(screen.getByLabelText('E-mail'), 'gabriel@clinicasorriso.com.br')
    await userEvent.type(screen.getByLabelText('Senha'), 'Forte#2026x')
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledTimes(1))
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'gabriel@clinicasorriso.com.br',
      password: 'Forte#2026x',
      options: { data: { name: 'Gabriel Barbosa', company_name: 'Clínica Sorriso' } },
    })
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/onboarding'))
  })

  it('mostra a ajuda "Se vazio, usamos seu e-mail." e manda company_name nulo quando vazio', async () => {
    auth.signUp.mockResolvedValue({ data: { session: {}, user: { id: 'u' } }, error: null })
    render(<SignupForm />)
    expect(screen.getByText('Se vazio, usamos seu e-mail.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Nome'), 'Ana')
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@x.co')
    await userEvent.type(screen.getByLabelText('Senha'), 'Forte#2026x')
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledTimes(1))
    expect(auth.signUp.mock.calls[0]![0].options.data).toEqual({ name: 'Ana', company_name: null })
  })

  it('e-mail já cadastrado mostra erro', async () => {
    auth.signUp.mockResolvedValue({
      data: { session: null, user: null },
      error: Object.assign(new Error('User already registered'), { code: 'user_already_exists', status: 422 }),
    })
    render(<SignupForm />)
    await userEvent.type(screen.getByLabelText('Nome'), 'Ana')
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@x.co')
    await userEvent.type(screen.getByLabelText('Senha'), 'Forte#2026x')
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Este e-mail já tem conta')
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it('senha fraca não envia e avisa', async () => {
    render(<SignupForm />)
    await userEvent.type(screen.getByLabelText('Nome'), 'Ana')
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@x.co')
    await userEvent.type(screen.getByLabelText('Senha'), 'abc123')
    expect(screen.getByText('Senha fraca — use 8+ caracteres, com números e símbolos.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(auth.signUp).not.toHaveBeenCalled()
  })
})

describe('RecoverForm', () => {
  it('envia o link com redirectTo /redefinir-senha e mostra "Enviamos um link"', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
    render(<RecoverForm />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@x.co')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar link' }))

    expect(await screen.findByRole('heading', { name: 'Enviamos um link para seu e-mail' })).toBeInTheDocument()
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('ana@x.co', {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    })
    expect(screen.getByText(/ana@x\.co/)).toBeInTheDocument()
  })
})
