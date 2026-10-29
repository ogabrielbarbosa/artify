'use client'

import { BookOpen, ExternalLink, FileText, Globe, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, ConfirmDialog, EmptyState, Input, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import type { JobRow } from '@/lib/queries/jobs'
import {
  knowledgeFileUrl,
  knowledgeKey,
  useAddKnowledgeLink,
  useDeleteKnowledge,
  useKnowledge,
  useUploadKnowledgePdf,
  type KnowledgeItem,
} from '@/lib/queries/knowledge'
import { useWorkspace } from '@/lib/workspace'
import { SectionHeader } from './Section'

const MAX_PDF_BYTES = 50 * 1024 * 1024

/** Motivo da falha, em português (códigos de `knowledge_item.error`). */
export const KNOWLEDGE_ERRORS: Record<string, string> = {
  login_required: 'o link pede login. Baixe o PDF e use Enviar PDF.',
  not_found: 'o link não abre mais.',
  too_large: 'o arquivo passa de 50 MB.',
  unsupported_type: 'o link não é um PDF nem uma página.',
  download_failed: 'não deu para baixar agora. Tente de novo.',
  duplicate: 'este arquivo já está na base.',
  extract_failed: 'não deu para ler o conteúdo.',
  blocked_url: 'esse endereço não é permitido.',
}

function actionError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'invalid_url') return 'Cole o link completo, começando com https://'
    if (err.code === 'invalid_args' || err.code === 'invalid_content') return 'O arquivo precisa ser PDF de até 50 MB.'
    if (err.code === 'not_configured') return 'O envio de arquivos não está disponível agora.'
  }
  return 'Não deu certo. Tente de novo.'
}

const byline = (i: KnowledgeItem) =>
  [i.authors.slice(0, 3).join(', ') + (i.authors.length > 3 ? ' et al.' : ''), i.year, i.venue].filter(Boolean).join(' · ')

function hostOf(url: string | null): string {
  if (!url) return 'PDF enviado'
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * Base de conhecimento (spec 2026-10-29): artigos, PDFs e páginas que a pessoa guarda por link ou
 * enviando o PDF. Cada item é lido uma vez; o assistente usa pelo MCP (`search_knowledge`).
 */
export function KnowledgeSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  const list = useKnowledge(companyId)
  const add = useAddKnowledgeLink()
  const upload = useUploadKnowledgePdf()
  const remove = useDeleteKnowledge()
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<KnowledgeItem | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const items = list.data ?? []

  // Uma leitura terminou (o job saiu da lista de ativos): recarrega a base.
  const reading = activeJobs.filter((j) => j.kind === 'collect_knowledge').length
  const previous = useRef(reading)
  useEffect(() => {
    if (reading < previous.current) void qc.invalidateQueries({ queryKey: knowledgeKey(companyId) })
    previous.current = reading
  }, [reading, companyId, qc])

  async function onAdd(e: FormEvent) {
    e.preventDefault()
    const value = url.trim()
    if (!value) return
    setError(null)
    try {
      await add.mutateAsync({ url: value })
      setUrl('')
    } catch (err) {
      setError(actionError(err))
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return
    setError(null)
    if (!/\.pdf$/i.test(file.name) || file.size > MAX_PDF_BYTES) {
      setError('O arquivo precisa ser PDF de até 50 MB.')
      return
    }
    try {
      await upload.mutateAsync({ file })
    } catch (err) {
      setError(actionError(err))
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function onOpen(i: KnowledgeItem) {
    // A aba abre já no clique (o bloqueador de pop-up barra a que abre depois do await).
    const tab = window.open('about:blank', '_blank')
    try {
      const { url: signed } = await knowledgeFileUrl(companyId, i.id)
      if (tab) tab.location.href = signed
    } catch {
      tab?.close()
      setError('Não deu para abrir o arquivo agora.')
    }
  }

  async function confirmRemove() {
    if (!removing) return
    try {
      await remove.mutateAsync({ id: removing.id })
      setRemoving(null)
    } catch (err) {
      setRemoving(null)
      setError(actionError(err))
    }
  }

  return (
    <section aria-labelledby="conexoes-base" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-base"
        title="Base de conhecimento"
        description="Artigos, PDFs e páginas para usar na criação. Cada link é lido uma vez e fica guardado."
      />

      <form onSubmit={(e) => void onAdd(e)} className="flex flex-col gap-2 md:flex-row md:items-start">
        <Input
          aria-label="Link do artigo, PDF ou página"
          placeholder="Cole o link do artigo, PDF ou página"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          wrapperClassName="min-w-0 flex-1"
          className="max-md:text-body-lg"
        />
        <div className="flex gap-2">
          <Button type="submit" icon={Plus} loading={add.isPending} disabled={!url.trim()}>
            Adicionar
          </Button>
          <Button type="button" variant="secondary" icon={Upload} loading={upload.isPending} onClick={() => fileInput.current?.click()}>
            Enviar PDF
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            aria-hidden
            tabIndex={-1}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </div>
      </form>
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}

      {list.isPending ? (
        <Skeleton className="h-17.5 w-full rounded-md" />
      ) : list.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar a base de conhecimento. Recarregue a página.
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="Nada na base ainda. Cole o link de um artigo do Google Scholar, SciELO ou CAPES."
          className="py-10"
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((i) => (
            <KnowledgeRow key={i.id} item={i} onOpen={() => void onOpen(i)} onRemove={() => setRemoving(i)} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Apagar da base? Não dá para desfazer."
        description={removing?.title ?? removing?.url ?? 'PDF enviado'}
        confirmLabel="Apagar"
        confirmIcon={Trash2}
        destructive
        loading={remove.isPending}
        onConfirm={() => void confirmRemove()}
      />
    </section>
  )
}

function KnowledgeRow({ item: i, onOpen, onRemove }: { item: KnowledgeItem; onOpen: () => void; onRemove: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const Icon = i.kind === 'html' ? Globe : FileText
  const name = i.title ?? hostOf(i.url)
  const by = byline(i)
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-text-secondary" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="break-words font-medium text-text-primary">{name}</p>
          {i.status === 'processing' && <p className="text-caption text-text-secondary">Lendo…</p>}
          {i.status === 'failed' && (
            <p className="text-caption text-error">Falhou: {KNOWLEDGE_ERRORS[i.error ?? ''] ?? 'não deu para ler.'}</p>
          )}
          {i.status === 'ready' && by && <p className="text-caption text-text-secondary">{by}</p>}
          {i.status === 'ready' && i.no_text && (
            <span className="w-fit rounded-sm border border-border px-1.5 text-caption text-text-secondary">Sem texto (PDF escaneado)</span>
          )}
          {i.abstract && (
            <button
              type="button"
              className="w-fit text-left text-caption text-text-secondary underline-offset-2 hover:underline coarse:min-h-10"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
            >
              {expanded ? 'Esconder resumo' : 'Ver resumo'}
            </button>
          )}
          {expanded && i.abstract && <p className="text-body text-text-secondary">{i.abstract}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pl-7">
        {i.file_path && i.status === 'ready' && (
          <Button size="sm" variant="secondary" onClick={onOpen}>
            Abrir
          </Button>
        )}
        {i.url && (
          <Button size="sm" variant="ghost" icon={ExternalLink} asChild>
            <a href={i.url} target="_blank" rel="noreferrer noopener">
              Link original
            </a>
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Apagar ${name}`} onClick={onRemove}>
          Apagar
        </Button>
      </div>
    </li>
  )
}
