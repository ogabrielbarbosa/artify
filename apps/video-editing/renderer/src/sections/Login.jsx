import { useState } from 'react'
import { ArrowRight, Lock, Mail, AlertTriangle } from 'lucide-react'
import { Button, Input, Logo } from '../components/ui'
import { unwrap } from '../lib/util'

export default function Login({ onLogin, notice }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(notice || null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onLogin(await unwrap(window.artify.login(email, password)))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full overflow-hidden">
      <div className="drag absolute inset-x-0 top-0 h-12" />
      {/* Lado da marca */}
      <div className="relative hidden flex-1 overflow-hidden border-r border-border lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div className="pointer-events-none absolute -top-40 -left-40 size-[620px] rounded-full bg-[radial-gradient(circle,#e4ff5726_0%,transparent_65%)]" />
        <div className="pointer-events-none absolute right-[-120px] bottom-[-160px] size-[520px] rounded-full bg-[radial-gradient(circle,#93b4ff1f_0%,transparent_65%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(#ffffff06_1px,transparent_1px),linear-gradient(90deg,#ffffff06_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_30%_40%,black,transparent_75%)]" />
        <Logo size={34} className="relative mt-6" />
        <div className="relative max-w-lg stagger">
          <p className="mb-4 text-overline font-medium tracking-[0.8px] text-brand uppercase">Seu estúdio de criação</p>
          <h1 className="font-display text-display font-semibold">Da ideia ao vídeo pronto, num lugar só.</h1>
          <p className="mt-5 text-body-lg text-text-secondary">Sua pipeline, o editor de vídeo e vozes com IA que rodam no seu Mac.</p>
          <div className="mt-10 grid grid-cols-3 gap-3">
            {[['Meus conteúdos', 'A pipeline do artify'], ['Editor de vídeo', 'Estúdio com linha do tempo'], ['Voz', 'Clone e crie vozes']].map(([t, d]) => (
              <div key={t} className="rounded-md border border-border bg-surface/70 p-4 backdrop-blur">
                <p className="text-sm font-medium">{t}</p>
                <p className="mt-1 text-caption text-text-tertiary">{d}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-caption text-text-tertiary">artify · sharkenapps</p>
      </div>
      {/* Formulário */}
      <div className="flex w-full items-center justify-center p-10 lg:w-[520px]">
        <form onSubmit={submit} className="w-full max-w-[360px] animate-page-in">
          <Logo size={32} className="mb-10 lg:hidden" />
          <h2 className="font-display text-h2 font-semibold">Entrar</h2>
          <p className="mt-1.5 text-body text-text-secondary">Use a mesma conta do site do artify.</p>
          <div className="mt-8 flex flex-col gap-4">
            <label className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-text-tertiary" />
              <Input className="h-11 pl-10" type="email" autoFocus required placeholder="seu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-text-tertiary" />
              <Input className="h-11 pl-10" type="password" required placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && (
              <p className="flex items-start gap-2 rounded-sm border border-[#ef444440] bg-error-muted px-3 py-2.5 text-sm text-[#fca5a5] animate-pop-in">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />{error}
              </p>
            )}
            <Button variant="brand" size="lg" type="submit" loading={busy} className="mt-2 w-full">
              Entrar {!busy && <ArrowRight />}
            </Button>
            <button type="button" onClick={() => window.artify.openWeb('/recuperar-senha')} className="cursor-pointer self-center text-sm text-text-secondary hover:text-text-primary">
              Esqueci minha senha
            </button>
          </div>
          <p className="mt-12 text-center text-caption text-text-tertiary">
            Não tem conta? <button type="button" onClick={() => window.artify.openWeb('/cadastro')} className="cursor-pointer text-text-secondary underline-offset-2 hover:underline">Criar no site</button>
          </p>
        </form>
      </div>
    </div>
  )
}
