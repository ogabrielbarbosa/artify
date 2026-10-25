'use client'

import { CircleAlert } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { Alert, Avatar, Button, Input, PLATFORM_ICON, Skeleton, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { avatarUrl } from '@/lib/avatar'
import { accountLabel, PLATFORM_LABEL, PLATFORMS, type Platform } from '@/lib/platform'
import { connectionErrorMessage, useAccounts, useAddAccount, useCreators, type AccountListItem } from '@/lib/queries/connections'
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
import { AccountRow, postsText } from './AccountRow'
import { ProfileName, ProfileTrigger } from './ProfileTrigger'
import { CrossNetworkNameCheck } from './CrossNetworkNameCheck'
import { NetworkAccountCard } from './NetworkAccountCard'
import { SectionHeader } from './Section'
import { useConnectionResult } from './useConnectionResult'

/** Rótulo do campo e dica de cada rede no modo limitado. */
const FIELD: Record<Platform, { label: string; placeholder: string; helper: string }> = {
  instagram: {
    label: '@ do seu Instagram',
    placeholder: '@usuario',
    helper: 'Aceita @usuario, nome do perfil ou link (instagram.com/usuario).',
  },
  linkedin: {
    label: 'Link do seu LinkedIn',
    placeholder: 'linkedin.com/in/seu-nome',
    helper: 'Cole o link do seu perfil (linkedin.com/in/seu-nome).',
  },
}

/** "Clínica Sorriso · 50 posts coletados". */
function ownDetail(a: AccountListItem): string {
  return [a.display_name, postsText(a.postCount, 'coletado')].filter(Boolean).join(' · ')
}

/**
 * Conexões → Minhas redes (F): a pessoa e um cartão por rede (conta e conexão oficial). A conta
 * entra só pela conexão oficial; o cartão tem Conectar ou Desconectar e nada mais: posts e perfil
 * se atualizam sozinhos nas rotinas das 4h (`daily_sync`, `daily_profiles`). Conectar com outro @
 * troca a conta própria (o OAuth prova o acesso). O @/link sem conexão (modo limitado) só aparece
 * quando o servidor não tem as chaves da rede (ambiente local e testes).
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
  const list = accounts.data ?? []
  const byPlatform = (p: Platform) => list.find((a) => a.platform === p)
  const ownCreatorId = list.find((a) => a.creator_id)?.creator_id ?? undefined

  const person = ownCreator.data?.[0]?.creator.display_name ?? null
  const ig = byPlatform('instagram')
  const li = byPlatform('linkedin')

  const accountBlock = (own: AccountListItem) => {
    const p = own.platform
    // Onboarding: coluna estreita; a AccountRow (linha de largura cheia) espremeria o @.
    if (variant === 'onboarding') {
      return (
        <ProfileTrigger account={own} avatarSize={32}>
          <div className="flex min-w-0 flex-col">
            <ProfileName account={own} />
            <span className="truncate text-caption text-text-secondary">{own.display_name ?? 'Coleta inicial na fila'}</span>
          </div>
        </ProfileTrigger>
      )
    }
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
                ? 'Deixe o perfil público para continuarmos.'
                : 'Deixe a conta pública para continuarmos.'
            }
          />
        )}
        <ul aria-label={`Minha conta no ${PLATFORM_LABEL[p]}`} className="flex flex-col">
          <AccountRow account={own} activeJob={activeJobs.find((j) => j.account_id === own.id)} detail={ownDetail(own)} />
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
      {list.length > 0 && person && (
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
      <CrossNetworkNameCheck instagram={ig} linkedin={li} />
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

    </section>
  )
}

/** Modo limitado (servidor sem as chaves da rede): campo do @/link e `addAccount own` na mesma pessoa, sem conexão. O erro da api (ex.: `own_exists`) aparece no campo. */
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
