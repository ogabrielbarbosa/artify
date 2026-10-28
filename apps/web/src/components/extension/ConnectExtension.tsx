'use client'

import { Puzzle } from 'lucide-react'
import { useState } from 'react'
import { Alert, Button, Card } from '@/components/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { sendToExtension } from '@/lib/extension'
import { useWorkspace } from '@/lib/workspace'

type Link = { tokenHash: string; email: string; companyId: string }
type State = { step: 'ready' } | { step: 'connecting' } | { step: 'done' } | { step: 'error'; error: string }

function errorText(error: string): string {
  if (error === 'not_installed') return 'Não encontramos a extensão neste navegador.'
  if (error === 'not_configured') return 'A conexão da extensão não está configurada no servidor.'
  return 'Não deu para conectar a extensão. Tente de novo.'
}

/**
 * Conecta a extensão do navegador à conta: pede à api um magic link de uso único e entrega só o hash à
 * extensão, que cria a própria sessão (não divide a do web).
 */
export function ConnectExtension({ extensionId }: { extensionId: string | null }) {
  const { email } = useWorkspace()
  const [state, setState] = useState<State>({ step: 'ready' })
  const storeUrl = process.env.NEXT_PUBLIC_EXTENSION_STORE_URL

  async function connect() {
    if (!extensionId) return
    setState({ step: 'connecting' })
    try {
      const link = await apiFetch<Link>('/v1/extension/link', { method: 'POST' })
      const res = await sendToExtension(extensionId, {
        type: 'autor:connect',
        tokenHash: link.tokenHash,
        companyId: link.companyId,
      })
      setState(res.ok ? { step: 'done' } : { step: 'error', error: res.error ?? 'failed' })
    } catch (err) {
      setState({ step: 'error', error: err instanceof ApiError ? err.code : 'failed' })
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 pt-10 pb-12">
      <Card className="flex flex-col gap-4 p-6">
        <div className="flex items-center gap-3">
          <Puzzle aria-hidden className="size-5 text-text-secondary" />
          <h1 className="text-h3 font-semibold text-text-primary">Extensão do navegador</h1>
        </div>
        {!extensionId ? (
          <p className="text-body text-text-secondary">
            Abra esta página pela extensão: clique no ícone do autor.ai no navegador e em “Entrar no autor.ai”.
          </p>
        ) : state.step === 'done' ? (
          <Alert tone="success" title="Extensão conectada. Pode fechar esta aba." />
        ) : (
          <>
            <p className="text-body text-text-secondary">
              A extensão vai adicionar perfis de inspiração em nome de <strong>{email}</strong>.
            </p>
            {state.step === 'error' && (
              <Alert
                tone="error"
                title={errorText(state.error)}
                description={
                  state.error === 'not_installed' && storeUrl ? (
                    <a className="underline" href={storeUrl} target="_blank" rel="noreferrer">
                      Instalar a extensão
                    </a>
                  ) : undefined
                }
              />
            )}
            <Button onClick={connect} loading={state.step === 'connecting'}>
              Conectar a extensão
            </Button>
          </>
        )}
      </Card>
    </div>
  )
}
