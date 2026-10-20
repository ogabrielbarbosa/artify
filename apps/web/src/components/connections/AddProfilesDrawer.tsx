'use client'

import { Plus } from 'lucide-react'
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Button, Drawer, Input, PLATFORM_ICON, Segmented, useToast } from '@/components/ui'
import { PLATFORM_LABEL, PLATFORMS, usePlatformFilter, type Platform } from '@/lib/platform'
import { lineError, splitPasted, toInput } from '@/lib/profile-lines'
import { connectionErrorMessage, useAccounts, useAddAccount } from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'

/** Uma linha do drawer: `error` é a checagem da tela; `apiError`, o que a api devolveu (fica até editar). */
type Line = { id: string; value: string; error: string | null; apiError: string | null }

let lineSeq = 0
const newLine = (value = ''): Line => ({ id: `l-${++lineSeq}`, value, error: null, apiError: null })
const filled = (l: Line) => l.value.trim() !== ''
/** Garante a linha vazia no fim. */
const withTrailing = (lines: Line[]): Line[] =>
  lines.length > 0 && !filled(lines[lines.length - 1]!) ? lines : [...lines, newLine()]

const PLACEHOLDER: Record<Platform, string> = { instagram: '@usuario', linkedin: 'linkedin.com/in/nome' }
const PLATFORM_OPTIONS = PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p], icon: PLATFORM_ICON[p] }))

/**
 * Adicionar perfis de inspiração (spec do catálogo de perfis, "Web"): escolhe a rede, cola um `@`/link por
 * linha (Enter abre a próxima, colar uma lista divide) e envia uma por vez como `rival`, sem nome nem pessoa.
 * As que falham ficam no drawer com o erro da api.
 */
export function AddProfilesDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { companyId } = useWorkspace()
  const own = useAccounts(companyId, 'own')
  const add = useAddAccount()
  const { toast } = useToast()
  const filter = usePlatformFilter()
  const [platform, setPlatform] = useState<Platform>(filter ?? 'instagram')
  const [lines, setLines] = useState<Line[]>(() => [newLine()])
  const [sending, setSending] = useState(false)
  // Trava síncrona: dois cliques seguidos chegam antes do re-render que desabilita o botão.
  const sendingRef = useRef(false)
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const focusNext = useRef<string | null>(null)

  // Abrir ou fechar recomeça: linhas vazias e, ao abrir, a rede do `?rede=`.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setLines([newLine()])
    if (open) setPlatform(filter ?? 'instagram')
  }

  useEffect(() => {
    const id = focusNext.current
    if (!id) return
    focusNext.current = null
    const el = inputs.current.get(id)
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [lines])

  const ownAccounts = own.data ?? []
  /** Erro da tela de cada linha; `others` = só as linhas anteriores (a primeira ocorrência vale). */
  function validate(list: Line[], p: Platform): Line[] {
    return list.map((l, i) => ({
      ...l,
      error: lineError(l.value, p, { own: ownAccounts, others: list.slice(0, i).filter(filled).map((o) => o.value) }),
    }))
  }

  const live = validate(lines, platform)
  const count = live.filter((l) => filled(l) && !l.error).length
  const blocked = lines.some((l) => filled(l) && l.error)

  function change(id: string, value: string) {
    setLines((prev) => withTrailing(prev.map((l) => (l.id === id ? { ...l, value, error: null, apiError: null } : l))))
  }

  function blur(id: string) {
    setLines((prev) => {
      const checked = validate(prev, platform)
      return prev.map((l, i) => (l.id === id ? { ...l, error: checked[i]!.error } : l))
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, index: number) {
    const line = lines[index]!
    if (e.key === 'Enter') {
      e.preventDefault()
      // Última linha já vazia: nada a abrir (sem empilhar linhas vazias).
      if (!filled(line) && index === lines.length - 1) return
      const next = lines[index + 1]
      if (next && !filled(next)) {
        inputs.current.get(next.id)?.focus()
        return
      }
      const created = newLine()
      focusNext.current = created.id
      setLines((prev) => [...prev.slice(0, index + 1), created, ...prev.slice(index + 1)])
    } else if (e.key === 'Backspace' && line.value === '' && index > 0) {
      e.preventDefault()
      focusNext.current = lines[index - 1]!.id
      setLines((prev) => withTrailing(prev.filter((l) => l.id !== line.id)))
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>, index: number) {
    const items = splitPasted(e.clipboardData.getData('text'))
    if (items.length < 2) return
    e.preventDefault()
    const pasted = items.map((v) => newLine(v))
    const next = withTrailing([...lines.slice(0, index), ...pasted, ...lines.slice(index + 1)])
    focusNext.current = next[index + pasted.length]?.id ?? null
    setLines(next)
  }

  function switchPlatform(p: Platform) {
    setPlatform(p)
    // O erro da api descrevia a linha na outra rede.
    setLines((prev) => validate(prev.map((l) => ({ ...l, apiError: null })), p))
  }

  async function submit() {
    if (sendingRef.current) return
    const checked = validate(lines, platform)
    if (checked.some((l) => filled(l) && l.error)) {
      setLines(checked)
      return
    }
    const todo = checked.filter(filled)
    if (todo.length === 0) return
    sendingRef.current = true
    setSending(true)
    const failed: Line[] = []
    let ok = 0
    for (const line of todo) {
      try {
        await add.mutateAsync({ input: toInput(line.value, platform), kind: 'rival' })
        ok += 1
      } catch (err) {
        failed.push({ ...line, apiError: connectionErrorMessage(err) })
      }
    }
    sendingRef.current = false
    setSending(false)
    if (failed.length === 0) onOpenChange(false)
    else setLines(withTrailing(failed))
    if (ok > 0) toast({ title: `${ok} ${ok === 1 ? 'perfil adicionado' : 'perfis adicionados'}. Coletando os posts.` })
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Adicionar perfis de inspiração">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        className="flex flex-col gap-4"
      >
        <Segmented options={PLATFORM_OPTIONS} value={platform} onValueChange={switchPlatform} label="Rede" />
        <p className="text-caption text-text-secondary">
          Cole um perfil por linha e aperte Enter para o próximo. Dá para colar uma lista inteira.
        </p>
        <div className="flex flex-col gap-2">
          {lines.map((line, i) => (
            <Input
              key={line.id}
              ref={(el) => {
                if (el) inputs.current.set(line.id, el)
                else inputs.current.delete(line.id)
              }}
              aria-label={`Perfil ${i + 1}`}
              value={line.value}
              onChange={(e) => change(line.id, e.target.value)}
              onBlur={() => blur(line.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              onPaste={(e) => onPaste(e, i)}
              placeholder={PLACEHOLDER[platform]}
              error={line.error ?? line.apiError}
              disabled={sending}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          ))}
        </div>
        <Button type="submit" icon={Plus} loading={sending} disabled={count === 0 || blocked} className="self-start">
          {`Adicionar ${count} ${count === 1 ? 'perfil' : 'perfis'}`}
        </Button>
      </form>
    </Drawer>
  )
}
