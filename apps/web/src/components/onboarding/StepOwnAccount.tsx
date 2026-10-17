'use client'

import { CircleAlert, CircleX } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button, Input, InstagramIcon, LinkedinIcon } from '@/components/ui'
import type { Platform } from '@/lib/platform'
import {
  connectionErrorMessage,
  looseHandle,
  useAccounts,
  useAddAccount,
  useRemoveAccount,
  useUpdateCompany,
} from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'

const HANDLE_HELPER = 'Aceita @usuario, nome do perfil ou link (instagram.com/usuario).'
const LINKEDIN_HELPER = 'Cole o link do seu perfil (linkedin.com/in/seu-nome).'

export type StepOwnAccountProps = {
  /** `id` do `<form>`: o botão de enviar pode ficar fora dele (`<button form={formId}>`). */
  formId: string
  /** Depois de gravar (nicho e contas): o passo segue sem esperar a coleta. */
  onDone: () => void
  onPendingChange?: (pending: boolean) => void
}

/**
 * Formulário "Conecte suas redes": @ do Instagram e/ou link do LinkedIn (ao menos uma), Conectar com
 * Instagram (em breve) e nicho opcional. Envia `updateCompany({ niche })` (se mudou) e um
 * `addAccount({ kind: 'own' })` por rede (a segunda entra na mesma pessoa). Voltar ao passo mostra as
 * contas já salvas: o mesmo valor não refaz nada; outro valor troca a conta da rede.
 */
export function StepOwnAccount({ formId, onDone, onPendingChange }: StepOwnAccountProps) {
  const ws = useWorkspace()
  const saved = useAccounts(ws.companyId, 'own')
  const [handle, setHandle] = useState('')
  const [linkedin, setLinkedin] = useState('')
  const [touched, setTouched] = useState({ instagram: false, linkedin: false })
  const [niche, setNiche] = useState(ws.niche ?? '')
  const [handleError, setHandleError] = useState<string | null>(null)
  const [linkedinError, setLinkedinError] = useState<string | null>(null)
  const [nicheError, setNicheError] = useState<string | null>(null)
  const add = useAddAccount()
  const remove = useRemoveAccount()
  const updateCompany = useUpdateCompany()
  const pending = add.isPending || remove.isPending || updateCompany.isPending

  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange])

  const ownBy = (platform: Platform) => saved.data?.find((a) => a.platform === platform)
  const savedInstagram = ownBy('instagram')
  const savedLinkedin = ownBy('linkedin')
  // As contas salvas preenchem os campos que a pessoa ainda não mexeu (ex.: voltou ao passo 1).
  useEffect(() => {
    if (savedInstagram && !touched.instagram) setHandle(`@${savedInstagram.handle}`)
    if (savedLinkedin && !touched.linkedin) setLinkedin(`linkedin.com/in/${savedLinkedin.handle}`)
  }, [savedInstagram?.handle, savedLinkedin?.handle, touched.instagram, touched.linkedin]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setHandleError(null)
    setLinkedinError(null)
    setNicheError(null)
    if (!handle.trim() && !linkedin.trim()) {
      setHandleError('Informe ao menos uma rede: Instagram ou LinkedIn')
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

    const networks = [
      { value: handle, current: savedInstagram, setError: setHandleError },
      { value: linkedin, current: savedLinkedin, setError: setLinkedinError },
    ]
    for (const { value, current, setError } of networks) {
      if (!value.trim()) continue
      if (current && looseHandle(value) === current.handle) continue
      try {
        if (current) await remove.mutateAsync({ id: current.id })
        await add.mutateAsync({ input: value, kind: 'own' })
      } catch (err) {
        setError(connectionErrorMessage(err))
        return
      }
    }
    onDone()
  }

  return (
    <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-6">
      <Input
        label="@ do seu Instagram"
        icon={InstagramIcon}
        value={handle}
        onChange={(e) => {
          setHandle(e.target.value)
          setTouched((t) => ({ ...t, instagram: true }))
          setHandleError(null)
        }}
        placeholder="@usuario"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-11"
        // Com erro, o helper continua logo abaixo (uma vez só, na mesma descrição do campo).
        error={
          handleError && (
            <span className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CircleAlert aria-hidden className="size-3.5" />
                {handleError}
              </span>
              <span className="text-text-tertiary">{HANDLE_HELPER}</span>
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
                setTouched((t) => ({ ...t, instagram: true }))
                setHandleError(null)
              }}
              className="cursor-pointer rounded-xs text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <CircleX aria-hidden className="size-4" />
            </button>
          )
        }
        helper={HANDLE_HELPER}
      />

      <Input
        label="Link do seu LinkedIn"
        icon={LinkedinIcon}
        value={linkedin}
        onChange={(e) => {
          setLinkedin(e.target.value)
          setTouched((t) => ({ ...t, linkedin: true }))
          setLinkedinError(null)
        }}
        placeholder="linkedin.com/in/seu-nome"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-11"
        error={linkedinError}
        helper={LINKEDIN_HELPER}
      />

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
