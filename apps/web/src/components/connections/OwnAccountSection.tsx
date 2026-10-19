'use client'

import { CircleAlert, Ellipsis, History, Plus, RefreshCw, Repeat } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { StepOwnAccount } from '@/components/onboarding/StepOwnAccount'
import {
  Alert,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  PLATFORM_ICON,
  Skeleton,
} from '@/components/ui'
import { ApiError } from '@/lib/api'
import { accountLabel, PLATFORM_LABEL, PLATFORMS, type Platform } from '@/lib/platform'
import {
  connectionErrorMessage,
  looseProfile,
  sameProfile,
  useAccounts,
  useAddAccount,
  useIngestAccount,
  useRemoveAccount,
  useSyncProfile,
  type AccountListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'
import { AccountRow, isActiveJob, postsText, rowJob } from './AccountRow'
import { SectionHeader } from './Section'

const OWN_FORM_ID = 'conexoes-own-account'

/** Rótulo do campo e dica de cada rede ao conectar ou trocar. */
const FIELD: Record<Platform, { label: string; placeholder: string; helper: string; swapLabel: string }> = {
  instagram: {
    label: '@ do seu Instagram',
    placeholder: '@usuario',
    helper: 'Aceita @usuario, nome do perfil ou link (instagram.com/usuario).',
    swapLabel: 'Novo @',
  },
  linkedin: {
    label: 'Link do seu LinkedIn',
    placeholder: 'linkedin.com/in/seu-nome',
    helper: 'Cole o link do seu perfil (linkedin.com/in/seu-nome).',
    swapLabel: 'Novo link',
  },
}

/** "Clínica Sorriso · 50 posts coletados". */
function ownDetail(a: AccountListItem): string {
  return [a.display_name, postsText(a.postCount, 'coletado')].filter(Boolean).join(' · ')
}

/**
 * Minha conta (mapa §6.1, spec §6.3): um bloco por rede (linha completa; o cartão do perfil abre no
 * hover, e o do LinkedIn mostra o perfil inteiro), Sincronizar perfil e Trocar @ em cada um, e
 * "Conectar <rede>" para a que falta. Sem nenhuma conta, o formulário do passo 1 do onboarding.
 */
export function OwnAccountSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const accounts = useAccounts(companyId, 'own')
  const rivals = useAccounts(companyId, 'rival')
  const refs = useAccounts(companyId, 'reference')
  const sync = useSyncProfile()
  const ingest = useIngestAccount()
  const remove = useRemoveAccount()
  const add = useAddAccount()

  const [swapTarget, setSwapTarget] = useState<AccountListItem | null>(null)
  // Conta de antes da troca: segura a linha na tela enquanto remove + adiciona.
  const [swapFrom, setSwapFrom] = useState<AccountListItem | null>(null)
  const [nextHandle, setNextHandle] = useState('')
  const [swapError, setSwapError] = useState<string | null>(null)
  // A nova conta falhou depois de remover a antiga: o erro fica acima do formulário.
  const [addFailure, setAddFailure] = useState<{ handle: string; message: string } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [savingForm, setSavingForm] = useState(false)
  const [connecting, setConnecting] = useState<Platform | null>(null)

  const swapping = swapFrom !== null
  const list = accounts.data ?? []
  const shown = swapFrom && !list.some((a) => a.id === swapFrom.id) ? [...list, swapFrom] : list
  const byPlatform = (p: Platform) => shown.find((a) => a.platform === p)
  const missing = PLATFORMS.filter((p) => !byPlatform(p))
  const ownCreatorId = list.find((a) => a.creator_id)?.creator_id ?? undefined

  function openSwap(a: AccountListItem) {
    setNextHandle('')
    setSwapError(null)
    setSwapTarget(a)
  }

  async function confirmSwap() {
    const own = swapTarget
    if (!own || swapping) return
    if (!nextHandle.trim()) {
      setSwapError(connectionErrorMessage(new ApiError(400, 'invalid_handle')))
      return
    }
    // Trocar não muda de rede (a outra rede tem o próprio bloco): nada é apagado se o link for de outra.
    if (looseProfile(nextHandle).platform !== own.platform) {
      setSwapError(`Informe um perfil do ${PLATFORM_LABEL[own.platform]}`)
      return
    }
    // Mesmo @: nada a trocar (e nada é apagado).
    if (sameProfile(nextHandle, own)) {
      setSwapTarget(null)
      return
    }
    // O `addAccount own` falharia com `account_exists` depois de já ter apagado a conta antiga.
    if ([...(rivals.data ?? []), ...(refs.data ?? [])].some((a) => sameProfile(nextHandle, a))) {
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
      await add.mutateAsync({ input: nextHandle, kind: 'own', creatorId: own.creator_id ?? undefined })
      setAddFailure(null)
    } catch (err) {
      // Sem conta própria e sem recarregar o /v1/me (que mandaria para o onboarding): fica aqui, com o erro.
      setAddFailure({ handle: nextHandle.trim(), message: connectionErrorMessage(err) })
    }
    setSwapFrom(null)
    setSwapTarget(null)
  }

  async function syncNow(a: AccountListItem) {
    setSyncError(null)
    try {
      await sync.mutateAsync({ id: a.id })
    } catch (err) {
      setSyncError(connectionErrorMessage(err))
    }
  }

  async function ingestNow(a: AccountListItem) {
    setSyncError(null)
    try {
      await ingest.mutateAsync({ id: a.id })
    } catch (err) {
      setSyncError(connectionErrorMessage(err))
    }
  }

  const swapButton = (a: AccountListItem, size: 'sm' | 'md') => (
    <Button variant="outline" size={size} icon={Repeat} onClick={() => openSwap(a)} disabled={swapping}>
      {a.platform === 'linkedin' ? 'Trocar perfil' : 'Trocar @'}
    </Button>
  )

  const swapPlatform = (swapFrom ?? swapTarget)?.platform ?? 'instagram'
  const swapLabel = (swapFrom ?? swapTarget) ? accountLabel((swapFrom ?? swapTarget)!) : ''

  return (
    <section aria-labelledby="conexoes-minha-conta" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-minha-conta"
        title="Minha conta"
        description="As redes que o autor.ai acompanha diariamente"
        actions={
          shown.length > 0 &&
          missing.map((p) => (
            <Button
              key={p}
              variant="outline"
              icon={Plus}
              disabled={connecting === p || swapping}
              onClick={() => setConnecting(p)}
            >
              Conectar {PLATFORM_LABEL[p]}
            </Button>
          ))
        }
      />

      {accounts.isPending ? (
        <Skeleton className="h-17.5 w-full rounded-md" />
      ) : accounts.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar sua conta. Recarregue a página.
        </p>
      ) : shown.length > 0 ? (
        <>
          {addFailure && (
            <Alert
              tone="error"
              icon={CircleAlert}
              title={`Não deu para adicionar ${addFailure.handle}`}
              description={`${addFailure.message}. A conta anterior já foi removida: conecte a rede de novo.`}
            />
          )}
          {syncError && (
            <p role="alert" className="text-caption text-error">
              {syncError}
            </p>
          )}
          {PLATFORMS.map((p) => {
            const own = byPlatform(p)
            if (!own) return null
            const activeJob = activeJobs.find((j) => j.account_id === own.id)
            const collecting = isActiveJob(rowJob(own, activeJob)?.status ?? 'succeeded')
            return (
              <div key={p} className="flex flex-col gap-3">
                {own.status === 'not_found' && (
                  <Alert
                    tone="error"
                    icon={CircleAlert}
                    title={
                      p === 'linkedin'
                        ? `Não encontramos o perfil ${accountLabel(own)} no LinkedIn`
                        : `Não encontramos @${own.handle} ou a conta é privada`
                    }
                    description={
                      p === 'linkedin'
                        ? 'Confira o link ou deixe o perfil público para continuarmos.'
                        : 'Confira o @ ou deixe a conta pública para continuarmos.'
                    }
                    action={swapButton(own, 'sm')}
                  />
                )}
                <ul aria-label={`Minha conta no ${PLATFORM_LABEL[p]}`} className="flex flex-col">
                  <AccountRow
                    account={own}
                    activeJob={activeJob}
                    detail={ownDetail(own)}
                    actions={
                      <div className="flex flex-wrap items-center gap-2">
                        {swapButton(own, 'md')}
                        <Button
                          variant="secondary"
                          icon={RefreshCw}
                          loading={sync.isPending && sync.variables?.id === own.id}
                          disabled={collecting || swapping}
                          onClick={() => void syncNow(own)}
                        >
                          Sincronizar perfil
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon"
                              icon={Ellipsis}
                              aria-label={`Ações de ${accountLabel(own)}`}
                              disabled={swapping}
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="w-56">
                            <DropdownMenuItem icon={History} disabled={collecting} onSelect={() => void ingestNow(own)}>
                              Coletar histórico completo
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    }
                  />
                </ul>
              </div>
            )
          })}
          {connecting && (
            <ConnectNetwork
              platform={connecting}
              creatorId={ownCreatorId}
              onClose={() => setConnecting(null)}
            />
          )}
        </>
      ) : (
        <div className="flex flex-col gap-5 rounded-md border border-border bg-surface p-5 md:p-6">
          {addFailure && (
            <Alert
              tone="error"
              icon={CircleAlert}
              title={`Não deu para adicionar ${addFailure.handle}`}
              description={`${addFailure.message}. A conta anterior já foi removida: informe a rede de novo.`}
            />
          )}
          <div className="max-w-140">
            <StepOwnAccount formId={OWN_FORM_ID} onPendingChange={setSavingForm} onDone={() => setAddFailure(null)} />
          </div>
          <div>
            <Button type="submit" form={OWN_FORM_ID} loading={savingForm}>
              Adicionar conta
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={swapTarget !== null}
        onOpenChange={(open) => !open && setSwapTarget(null)}
        title={swapPlatform === 'linkedin' ? 'Trocar o perfil do LinkedIn?' : `Trocar ${swapLabel}?`}
        description={`Os posts de ${swapLabel} serão apagados, junto com as análises e métricas, e a coleta recomeça com ${swapPlatform === 'linkedin' ? 'o novo perfil' : 'o novo @'}. Não é possível desfazer.`}
        confirmLabel={swapPlatform === 'linkedin' ? 'Trocar perfil' : 'Trocar @'}
        confirmIcon={Repeat}
        destructive
        loading={swapping}
        confirmDisabled={!nextHandle.trim()}
        onConfirm={() => void confirmSwap()}
      >
        <Input
          label={FIELD[swapPlatform].swapLabel}
          icon={PLATFORM_ICON[swapPlatform]}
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
          placeholder={FIELD[swapPlatform].placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={swapError}
          helper={FIELD[swapPlatform].helper}
        />
      </ConfirmDialog>
    </section>
  )
}

/** "Conectar <rede>": campo do @/link e `addAccount own` na mesma pessoa. O erro da api (ex.: `own_exists`) aparece no campo. */
function ConnectNetwork({
  platform,
  creatorId,
  onClose,
}: {
  platform: Platform
  creatorId: string | undefined
  onClose: () => void
}) {
  const add = useAddAccount()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const field = FIELD[platform]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (add.isPending) return
    if (!value.trim()) {
      setError(connectionErrorMessage(new ApiError(400, 'invalid_handle')))
      return
    }
    try {
      await add.mutateAsync({ input: value, kind: 'own', creatorId })
      onClose()
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 md:flex-row md:items-start md:p-5"
    >
      <Input
        label={field.label}
        icon={PLATFORM_ICON[platform]}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setError(null)
        }}
        placeholder={field.placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        wrapperClassName="md:flex-1"
        error={error}
        helper={field.helper}
      />
      <div className="flex gap-2 md:mt-6">
        <Button type="submit" loading={add.isPending}>
          Conectar
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
