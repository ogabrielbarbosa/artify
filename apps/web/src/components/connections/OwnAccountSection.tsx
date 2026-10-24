'use client'

import { CircleAlert, Ellipsis, History, RefreshCw, Repeat } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import {
  Alert,
  Avatar,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  PLATFORM_ICON,
  Skeleton,
  useToast,
} from '@/components/ui'
import { ApiError } from '@/lib/api'
import { avatarUrl } from '@/lib/avatar'
import { sameName } from '@/lib/name-check'
import { accountLabel, PLATFORM_LABEL, PLATFORMS, type Platform } from '@/lib/platform'
import {
  connectionErrorMessage,
  looseProfile,
  sameProfile,
  useAccounts,
  useAddAccount,
  useCreators,
  useIngestAccount,
  useRemoveAccount,
  useSyncProfile,
  type AccountListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import {
  CONNECTION_ERRORS,
  isReturnTo,
  startConnection,
  useAvailability,
  useDisconnect,
  useNetworks,
  type ReturnTo,
} from '@/lib/queries/networks'
import { useWorkspace } from '@/lib/workspace'
import { AccountRow, isActiveJob, postsText, rowJob } from './AccountRow'
import { ProfileName, ProfileTrigger } from './ProfileTrigger'
import { NetworkAccountCard } from './NetworkAccountCard'
import { SectionHeader } from './Section'
import { useConnectionResult } from './useConnectionResult'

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
 * Conexões → Minhas redes (F): a pessoa e um cartão por rede (conta, conexão oficial e coleta). A
 * conta entra pela conexão oficial; o @/link sem conexão é o modo limitado. Sincronizar perfil e
 * Trocar @ seguem na linha da conta.
 */
export function OwnAccountSection({
  activeJobs,
  variant = 'page',
  returnTo: fixedReturnTo,
}: {
  activeJobs: JobRow[]
  /** `onboarding`: sem o cabeçalho da seção e com os cartões compactos (passo 1). */
  variant?: 'page' | 'onboarding'
  /** Volta do OAuth fixa (o onboarding volta ao próprio passo); senão o `?returnTo=` ou `/conexoes`. */
  returnTo?: ReturnTo
}) {
  const { companyId, companyName, actingAsAdmin } = useWorkspace()
  const availability = useAvailability()
  const networks = useNetworks(companyId)
  const disconnect = useDisconnect(companyId)
  const ownCreator = useCreators(companyId, 'own')
  const params = useSearchParams()
  const { toast } = useToast()
  useConnectionResult()
  const [busy, setBusy] = useState<Platform | null>(null)
  // O onboarding manda `?returnTo=/onboarding?passo=N`: a volta do OAuth segue para lá.
  const back = params.get('returnTo')
  const returnTo = fixedReturnTo ?? (isReturnTo(back) ? back : '/conexoes')

  async function connect(platform: Platform, profileUrl?: string) {
    setBusy(platform)
    try {
      await startConnection(platform, returnTo, profileUrl ? { profileUrl } : {})
    } catch (err) {
      setBusy(null)
      toast({
        tone: 'error',
        title: 'Não deu para conectar',
        description: err instanceof ApiError ? (CONNECTION_ERRORS[err.code] ?? err.message) : CONNECTION_ERRORS.internal,
      })
    }
  }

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

  const swapping = swapFrom !== null
  const list = accounts.data ?? []
  const shown = swapFrom && !list.some((a) => a.id === swapFrom.id) ? [...list, swapFrom] : list
  const byPlatform = (p: Platform) => shown.find((a) => a.platform === p)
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
      setSwapError('Essa conta já está em Perfis de inspiração')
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
  const swapConnection = networks.data?.connections.find((c) => c.platform === swapPlatform && c.status === 'active') ?? null
  const swapConnected = swapConnection !== null
  const swapScheduled = networks.data?.scheduled[swapPlatform] ?? 0

  const person = ownCreator.data?.[0]?.creator.display_name ?? null
  const ig = byPlatform('instagram')
  const li = byPlatform('linkedin')
  const twoPeople = ig && li && !sameName(ig.display_name, li.display_name)

  const accountBlock = (own: AccountListItem) => {
    const p = own.platform
    // Onboarding: coluna estreita; a AccountRow (linha de largura cheia) espremeria o @. Linha curta + Trocar.
    if (variant === 'onboarding') {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ProfileTrigger account={own} avatarSize={32}>
            <div className="flex min-w-0 flex-col">
              <ProfileName account={own} />
              <span className="truncate text-caption text-text-secondary">{own.display_name ?? 'Coleta inicial na fila'}</span>
            </div>
          </ProfileTrigger>
          {swapButton(own, 'sm')}
        </div>
      )
    }
    const activeJob = activeJobs.find((j) => j.account_id === own.id)
    const collecting = isActiveJob(rowJob(own, activeJob)?.status ?? 'succeeded')
    return (
      <div className="flex flex-col gap-3">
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
  }

  return (
    <section aria-labelledby="conexoes-minha-conta" className="flex flex-col gap-4">
      {variant === 'page' ? (
        <SectionHeader
          id="conexoes-minha-conta"
          title="Minha conta"
          description="Conecte suas redes pela API oficial; o autor.ai acompanha cada uma todo dia"
        />
      ) : (
        <h2 id="conexoes-minha-conta" className="sr-only">
          Minha conta
        </h2>
      )}
      {actingAsAdmin && (
        <Alert
          tone="info"
          title={`Você está no workspace de ${companyName}`}
          description="A conexão fica neste workspace e usa a conta em que você entrar na rede."
        />
      )}
      {shown.length > 0 && person && (
        <div className="flex items-center gap-3">
          <Avatar name={person} src={avatarUrl(ig?.avatar_path ?? li?.avatar_path ?? null)} size={40} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-body font-medium text-text-primary">{person}</span>
            <span className="truncate text-caption text-text-secondary">
              {[ig ? `Instagram @${ig.handle}` : null, li ? `LinkedIn in/${li.handle}` : null].filter(Boolean).join(' · ')}
            </span>
          </div>
        </div>
      )}
      {twoPeople && (
        <Alert
          tone="warning"
          title={`Seu Instagram é de ${ig.display_name} e seu LinkedIn de ${li.display_name}. São a mesma pessoa?`}
          description="Se um dos dois não for seu, use Trocar no cartão da rede."
        />
      )}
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

      {accounts.isPending || availability.isPending || networks.isPending ? (
        <Skeleton className="h-48 w-full rounded-md" />
      ) : accounts.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar sua conta. Recarregue a página.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {PLATFORMS.map((p) => {
            const own = byPlatform(p)
            return (
              <NetworkAccountCard
                key={p}
                platform={p}
                available={Boolean(availability.data?.[p])}
                connection={networks.data?.connections.find((c) => c.platform === p) ?? null}
                account={own ? { handle: own.handle, display_name: own.display_name } : null}
                scheduledCount={networks.data?.scheduled[p] ?? 0}
                busy={busy === p}
                onConnect={(profileUrl) => void connect(p, profileUrl)}
                onDisconnect={async () => {
                  await disconnect.mutateAsync(p)
                  toast({ tone: 'success', title: `${PLATFORM_LABEL[p]} desconectado` })
                }}
                limitedForm={<ConnectNetwork platform={p} creatorId={ownCreatorId} />}
                compact={variant === 'onboarding'}
              >
                {own ? accountBlock(own) : null}
              </NetworkAccountCard>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={swapTarget !== null}
        onOpenChange={(open) => !open && setSwapTarget(null)}
        title={swapPlatform === 'linkedin' ? 'Trocar o perfil do LinkedIn?' : `Trocar ${swapLabel}?`}
        description={`Os posts de ${swapLabel} serão apagados, junto com as análises e métricas, e a coleta recomeça com ${swapPlatform === 'linkedin' ? 'o novo perfil' : 'o novo @'}.${swapConnected ? ` A conexão oficial é desfeita${swapScheduled > 0 ? ` e ${swapScheduled} agendado(s) vão falhar` : ''}; conecte a conta nova depois.` : ''} Não é possível desfazer.`}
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

/** Modo limitado: campo do @/link e `addAccount own` na mesma pessoa, sem conexão. O erro da api (ex.: `own_exists`) aparece no campo. */
function ConnectNetwork({ platform, creatorId }: { platform: Platform; creatorId: string | undefined }) {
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
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Acompanhar ${PLATFORM_LABEL[platform]} sem conexão`}
      className="flex flex-col gap-3 md:flex-row md:items-start"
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
          Acompanhar
        </Button>
      </div>
    </form>
  )
}
