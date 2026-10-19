'use client'

import { Plus } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Button, Input } from '@/components/ui'
import { connectionErrorMessage, sameProfile, useAccounts, useAddAccount } from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'

/** Cada `@`/link separado por espaço, vírgula ou quebra de linha. */
export function splitInputs(raw: string): string[] {
  return raw.split(/[\s,]+/).filter(Boolean)
}

/**
 * Novo perfil de inspiração: nome (opcional) + um ou mais `@`/links, de qualquer rede. O primeiro cria a pessoa
 * (`addAccount rival`); os outros entram nela pelo `creatorId` que a api devolveu.
 */
export function AddCreatorForm() {
  const { companyId } = useWorkspace()
  const own = useAccounts(companyId, 'own')
  const add = useAddAccount()
  const [name, setName] = useState('')
  const [links, setLinks] = useState('')
  const [error, setError] = useState<string | null>(null)
  // A pessoa criada pelo primeiro link vale até o formulário ser limpo: reenviar o que faltou entra nela.
  const creatorRef = useRef<string | undefined>(undefined)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (add.isPending) return
    const inputs = splitInputs(links)
    if (inputs.length === 0) return
    if (own.data?.some((a) => inputs.some((i) => sameProfile(i, a)))) {
      setError('Essa é a sua conta')
      return
    }
    setError(null)
    let creatorId = creatorRef.current
    const left = [...inputs]
    try {
      const displayName = name.trim() || undefined
      while (left.length > 0) {
        const input = left[0]!
        const res = await add.mutateAsync({ input, kind: 'rival', creatorId, displayName: creatorId ? undefined : displayName })
        creatorId = res.creator.id
        creatorRef.current = creatorId
        left.shift()
      }
      creatorRef.current = undefined
      setName('')
      setLinks('')
    } catch (err) {
      // O que já entrou fica; o campo mantém só o que faltou.
      setLinks(left.join(' '))
      setError(connectionErrorMessage(err))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 md:flex-row md:items-start">
      <Input
        label="Nome do perfil (opcional)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Ex.: Dra. Juliana"
        autoComplete="off"
        wrapperClassName="md:w-60"
      />
      <Input
        label="@ ou links do perfil"
        value={links}
        onChange={(e) => {
          setLinks(e.target.value)
          setError(null)
        }}
        placeholder="@usuario linkedin.com/in/nome"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        error={error}
        helper="Instagram e/ou LinkedIn, separados por espaço."
        wrapperClassName="md:flex-1"
      />
      <Button type="submit" icon={Plus} loading={add.isPending} className="md:mt-6">
        Adicionar perfil
      </Button>
    </form>
  )
}
