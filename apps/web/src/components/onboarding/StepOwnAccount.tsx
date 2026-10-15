'use client'

import { CircleAlert, CircleX } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button, Input, InstagramIcon } from '@/components/ui'
import { ApiError } from '@/lib/api'
import {
  connectionErrorMessage,
  useAddAccount,
  useRemoveAccount,
  useUpdateCompany,
} from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'

export type OwnAccountRef = { id: string; handle: string }

export type StepOwnAccountProps = {
  /** `id` do `<form>`: o botão de enviar pode ficar fora dele (`<button form={formId}>`). */
  formId: string
  /** Conta própria já adicionada nesta sessão (voltar ao passo 1): mesmo @ não refaz nada; outro @ troca. */
  current?: OwnAccountRef | null
  onDone: (account: OwnAccountRef) => void
  onPendingChange?: (pending: boolean) => void
}

/** Só para comparar com o @ já salvo (o core é quem valida e normaliza). */
const looseHandle = (s: string) => s.trim().replace(/^@/, '').toLowerCase()

/**
 * Formulário "Sua conta do Instagram": @ (aceita @, nome ou link), Conectar com Instagram (em breve)
 * e nicho opcional. Envia `updateCompany({ niche })` (se mudou) e `addAccount({ kind: 'own' })`, e
 * segue sem esperar a coleta.
 */
export function StepOwnAccount({ formId, current, onDone, onPendingChange }: StepOwnAccountProps) {
  const ws = useWorkspace()
  const [handle, setHandle] = useState(current ? `@${current.handle}` : '')
  const [niche, setNiche] = useState(ws.niche ?? '')
  const [handleError, setHandleError] = useState<string | null>(null)
  const [nicheError, setNicheError] = useState<string | null>(null)
  const add = useAddAccount()
  const remove = useRemoveAccount()
  const updateCompany = useUpdateCompany()
  const pending = add.isPending || remove.isPending || updateCompany.isPending

  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setHandleError(null)
    setNicheError(null)
    if (!handle.trim()) {
      setHandleError(connectionErrorMessage(new ApiError(400, 'invalid_handle')))
      return
    }

    const nextNiche = niche.trim() || null
    if (nextNiche !== (ws.niche ?? null)) {
      try {
        await updateCompany.mutateAsync({ niche: nextNiche })
      } catch (err) {
        setNicheError(connectionErrorMessage(err))
        return
      }
    }

    if (current && looseHandle(handle) === current.handle) {
      onDone(current)
      return
    }
    try {
      if (current) await remove.mutateAsync({ id: current.id })
      const { account } = await add.mutateAsync({ handle, kind: 'own' })
      onDone({ id: account.id, handle: account.handle })
    } catch (err) {
      setHandleError(connectionErrorMessage(err))
    }
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-6">
      <Input
        label="@ do seu Instagram"
        icon={InstagramIcon}
        value={handle}
        onChange={(e) => {
          setHandle(e.target.value)
          setHandleError(null)
        }}
        placeholder="@usuario"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-11"
        error={
          handleError && (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CircleAlert aria-hidden className="size-3.5" />
              {handleError}
            </span>
          )
        }
        trailing={
          handle && (
            <button
              type="button"
              aria-label="Limpar"
              onClick={() => {
                setHandle('')
                setHandleError(null)
              }}
              className="cursor-pointer rounded-xs text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <CircleX aria-hidden className="size-4" />
            </button>
          )
        }
        helper="Aceita @usuario, nome do perfil ou link (instagram.com/usuario)."
      />
      {handleError && (
        <p className="-mt-5 text-caption text-text-tertiary">
          Aceita @usuario, nome do perfil ou link (instagram.com/usuario).
        </p>
      )}

      <div className="flex items-center gap-3 text-caption text-text-tertiary" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>

      <Button variant="outline" icon={InstagramIcon} disabled className="h-11 w-full">
        Conectar com Instagram (em breve)
      </Button>

      <Input
        label={
          <>
            Nicho <span className="font-normal text-text-tertiary">(opcional)</span>
          </>
        }
        value={niche}
        onChange={(e) => {
          setNiche(e.target.value)
          setNicheError(null)
        }}
        placeholder="Ex.: marketing para dentistas"
        className="h-11"
        wrapperClassName="mt-6"
        error={nicheError}
        helper="Ajuda a comparar você com perfis do mesmo nicho."
      />
    </form>
  )
}
