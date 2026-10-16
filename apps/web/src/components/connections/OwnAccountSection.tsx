'use client'

import { CircleAlert, RefreshCw, Repeat } from 'lucide-react'
import { useState } from 'react'
import { StepOwnAccount } from '@/components/onboarding/StepOwnAccount'
import { Alert, Button, ConfirmDialog, Input, InstagramIcon, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import {
  connectionErrorMessage,
  looseHandle,
  useAccounts,
  useAddAccount,
  useRemoveAccount,
  useSyncProfile,
  type AccountListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'
import { AccountRow, isActiveJob, postsText, rowJob } from './AccountRow'
import { SectionHeader } from './Section'

const OWN_FORM_ID = 'conexoes-own-account'

/** "Clínica Sorriso · 50 posts coletados". */
function ownDetail(a: AccountListItem): string {
  return [a.display_name, postsText(a.postCount, 'coletado')].filter(Boolean).join(' · ')
}

/**
 * Minha conta (mapa §6.1, spec do perfil §7): linha completa (o cartão do perfil abre no hover), Sincronizar perfil e Trocar @
 * (remove a própria e adiciona a nova). Sem conta, o formulário do passo 1 do onboarding.
 */
export function OwnAccountSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const accounts = useAccounts(companyId, 'own')
  const rivals = useAccounts(companyId, 'rival')
  const refs = useAccounts(companyId, 'reference')
  const sync = useSyncProfile()
  const remove = useRemoveAccount()
  const add = useAddAccount()

  const [swapOpen, setSwapOpen] = useState(false)
  // Conta de antes da troca: segura a linha na tela enquanto remove + adiciona.
  const [swapFrom, setSwapFrom] = useState<AccountListItem | null>(null)
  const [nextHandle, setNextHandle] = useState('')
  const [swapError, setSwapError] = useState<string | null>(null)
  // A nova conta falhou depois de remover a antiga: o erro fica acima do formulário vazio.
  const [addFailure, setAddFailure] = useState<{ handle: string; message: string } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [savingForm, setSavingForm] = useState(false)

  const swapping = swapFrom !== null
  const own = accounts.data?.[0] ?? (swapping ? swapFrom : null)
  const activeJob = own ? activeJobs.find((j) => j.account_id === own.id) : undefined
  const collecting = own ? isActiveJob(rowJob(own, activeJob)?.status ?? 'succeeded') : false

  function openSwap() {
    setNextHandle('')
    setSwapError(null)
    setSwapOpen(true)
  }

  async function confirmSwap() {
    if (!own || swapping) return
    if (!nextHandle.trim()) {
      setSwapError(connectionErrorMessage(new ApiError(400, 'invalid_handle')))
      return
    }
    const handle = looseHandle(nextHandle)
    // Mesmo @: nada a trocar (e nada é apagado).
    if (handle === own.handle) {
      setSwapOpen(false)
      return
    }
    // O `addAccount own` falharia com `account_exists` depois de já ter apagado a conta antiga.
    if ([...(rivals.data ?? []), ...(refs.data ?? [])].some((a) => a.handle === handle)) {
      setSwapError('Essa conta já está em Rivais ou Referências')
      return
    }
    setSwapFrom(own)
    try {
      await remove.mutateAsync({ id: own.id })
    } catch (err) {
      setSwapFrom(null)
      setSwapError(connectionErrorMessage(err))
      return
    }
    try {
      // Sucesso: o `addAccount own` recarrega o /v1/me só agora, com a nova conta.
      await add.mutateAsync({ handle: nextHandle, kind: 'own' })
      setAddFailure(null)
    } catch (err) {
      // Sem conta própria e sem recarregar o /v1/me (que mandaria para o onboarding): fica aqui,
      // no formulário vazio, com o erro.
      setAddFailure({ handle: `@${looseHandle(nextHandle)}`, message: connectionErrorMessage(err) })
    }
    setSwapFrom(null)
    setSwapOpen(false)
  }

  async function syncNow() {
    if (!own) return
    setSyncError(null)
    try {
      await sync.mutateAsync({ id: own.id })
    } catch (err) {
      setSyncError(connectionErrorMessage(err))
    }
  }

  const swapButton = (size: 'sm' | 'md') => (
    <Button variant="outline" size={size} icon={Repeat} onClick={openSwap} disabled={swapping}>
      Trocar @
    </Button>
  )

  return (
    <section aria-labelledby="conexoes-minha-conta" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-minha-conta"
        title="Minha conta"
        description="A conta do Instagram que o autor.ai acompanha diariamente"
        actions={
          own && (
            <>
              {swapButton('md')}
              <Button
                variant="secondary"
                icon={RefreshCw}
                loading={sync.isPending}
                disabled={collecting || swapping}
                onClick={() => void syncNow()}
              >
                Sincronizar perfil
              </Button>
            </>
          )
        }
      />

      {accounts.isPending ? (
        <Skeleton className="h-17.5 w-full rounded-md" />
      ) : accounts.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar sua conta. Recarregue a página.
        </p>
      ) : own ? (
        <>
          {own.status === 'not_found' && (
            <Alert
              tone="error"
              icon={CircleAlert}
              title={`Não encontramos @${own.handle} ou a conta é privada`}
              description="Confira o @ ou deixe a conta pública para continuarmos."
              action={swapButton('sm')}
            />
          )}
          {syncError && (
            <p role="alert" className="text-caption text-error">
              {syncError}
            </p>
          )}
          <ul aria-label="Minha conta" className="flex flex-col">
            <AccountRow account={own} activeJob={activeJob} detail={ownDetail(own)} />
          </ul>
        </>
      ) : (
        <div className="flex flex-col gap-5 rounded-md border border-border bg-surface p-5 md:p-6">
          {addFailure && (
            <Alert
              tone="error"
              icon={CircleAlert}
              title={`Não deu para adicionar ${addFailure.handle}`}
              description={`${addFailure.message}. A conta anterior já foi removida: informe o @ de novo.`}
            />
          )}
          <div className="max-w-140">
            <StepOwnAccount
              formId={OWN_FORM_ID}
              onPendingChange={setSavingForm}
              onDone={() => setAddFailure(null)}
            />
          </div>
          <div>
            <Button type="submit" form={OWN_FORM_ID} icon={InstagramIcon} loading={savingForm}>
              Adicionar conta
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={swapOpen}
        onOpenChange={setSwapOpen}
        title={`Trocar @${(swapFrom ?? own)?.handle ?? ''}?`}
        description={`Os posts de @${(swapFrom ?? own)?.handle ?? ''} serão apagados, junto com as análises e métricas, e a coleta recomeça com o novo @. Não é possível desfazer.`}
        confirmLabel="Trocar @"
        confirmIcon={Repeat}
        destructive
        loading={swapping}
        confirmDisabled={!nextHandle.trim()}
        onConfirm={() => void confirmSwap()}
      >
        <Input
          label="Novo @"
          icon={InstagramIcon}
          value={nextHandle}
          onChange={(e) => {
            setNextHandle(e.target.value)
            setSwapError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void confirmSwap()
            }
          }}
          placeholder="@usuario"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={swapError}
          helper="Aceita @usuario, nome do perfil ou link (instagram.com/usuario)."
        />
      </ConfirmDialog>
    </section>
  )
}
