'use client'

import { ArrowLeft, ChevronDown, ExternalLink, RefreshCw, SquareKanban, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { notFound, useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { PageHeader } from '@/components/shell/PageHeader'
import { Button, ConfirmDialog, Skeleton, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { mediaKind } from '@/lib/format'
import { LABELS, type CardFormat } from '@/lib/labels'
import { KIND_TAB, kindTabHref, libraryReturnHref } from '@/lib/library-url'
import { accountLabel, PLATFORM_LABEL, platformOf, usePlatformFilter, withPlatform } from '@/lib/platform'
import {
  useCreateCardFromSource,
  useDeletePosts,
  usePost,
  usePostGrowth,
  usePostsRealtime,
  useReanalyzePosts,
  type PostDetailData,
} from '@/lib/queries/posts'
import { useWorkspace } from '@/lib/workspace'
import { AnalysisSections } from './AnalysisSections'
import { GrowthCurve } from './GrowthCurve'
import { tabLabel } from './LibraryTabs'
import { OutlierPanel } from './OutlierPanel'
import { PostCover, PostIdentity } from './PostHeader'
import { PostMetrics } from './PostMetrics'
import { OfficialPostMetrics } from './OfficialPostMetrics'
import { SnapshotChart } from './SnapshotChart'

const TITLE_MAX = 80
const CAPTION_CLAMP_CHARS = 160

/** Título do card novo: o tema da análise, senão o começo da legenda, senão o @. */
export function cardTitleFor(post: PostDetailData): string {
  const topic = post.analysis?.topic?.trim()
  if (topic) return topic
  const caption = post.caption?.replace(/\s+/g, ' ').trim()
  if (caption) return caption.slice(0, TITLE_MAX).trimEnd()
  return accountLabel({ platform: platformOf(post), handle: post.account.handle })
}

export const cardFormatFor = (post: PostDetailData): CardFormat =>
  platformOf(post) === 'linkedin' ? post.format : post.format === 'reel' ? 'reel' : 'carousel'

function hashtagCount(caption: string): number {
  return caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0
}

/** LinkedIn: o texto inteiro do post é a peça principal; a mídia, quando existe, vem abaixo. */
function PostText({ text }: { text: string | null }) {
  const body = text?.trim() ?? ''
  return (
    <section aria-label="Texto do post" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-body font-medium text-text-primary">
        Texto do post
        {body && <span className="text-caption font-normal text-text-tertiary">{body.length} caracteres</span>}
      </h2>
      {body ? (
        <p className="text-body-lg break-words whitespace-pre-line text-text-primary">{body}</p>
      ) : (
        <p className="text-sm text-text-tertiary">Post sem texto.</p>
      )}
    </section>
  )
}

function CaptionCard({ caption }: { caption: string | null }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  const text = caption?.trim() ?? ''
  const tags = hashtagCount(text)
  // Só oferece expandir quando a legenda passa das ~4 linhas do recolhido.
  const long = text.length > CAPTION_CLAMP_CHARS || text.split('\n').length > 4
  return (
    <section aria-label="Legenda" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-body font-medium text-text-primary">
          Legenda
          {text && (
            <span className="text-caption font-normal text-text-tertiary">
              {text.length} caracteres · {tags === 1 ? '1 hashtag' : `${tags} hashtags`}
            </span>
          )}
        </h2>
        {long && (
          <Button
            variant="ghost"
            size="icon-sm"
            icon={ChevronDown}
            aria-label={open ? 'Recolher legenda' : 'Mostrar legenda completa'}
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((v) => !v)}
            className={cn('[&_svg]:transition-transform', open && '[&_svg]:rotate-180')}
          />
        )}
      </div>
      {text ? (
        <>
          <p
            id={bodyId}
            className={cn('text-sm break-words whitespace-pre-line text-text-secondary', long && !open && 'line-clamp-4')}
          >
            {text}
          </p>
          {long && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="self-start cursor-pointer rounded-xs text-caption font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {open ? 'Mostrar menos' : 'Mostrar legenda completa'}
            </button>
          )}
        </>
      ) : (
        <p className="text-sm text-text-tertiary">Post sem legenda.</p>
      )}
    </section>
  )
}

function Breadcrumb({ post }: { post: PostDetailData }) {
  const kind = post.account.kind
  const tab = KIND_TAB[kind]
  const platform = usePlatformFilter()
  const handle = accountLabel({ platform: platformOf(post), handle: post.account.handle })
  return (
    <nav aria-label="Caminho" className="flex min-w-0 items-center gap-2 text-sm text-text-secondary">
      <ArrowLeft aria-hidden className="size-4 shrink-0" />
      <Link href={withPlatform(libraryReturnHref(kind), platform)} className="shrink-0 rounded-xs outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring">
        {tab === 'meus' ? tabLabel(tab) : 'Base de conhecimento'}
      </Link>
      {tab !== 'meus' && (
        <>
          <span aria-hidden>/</span>
          <Link href={withPlatform(kindTabHref(kind), platform)} className="shrink-0 rounded-xs outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring">
            {tabLabel(tab)}
          </Link>
        </>
      )}
      <span aria-hidden>/</span>
      <span aria-current="page" className="min-w-0 truncate font-medium text-text-primary">
        {handle} · {LABELS.postFormat[post.format]}
      </span>
    </nav>
  )
}

function DetailSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-8 lg:flex-row">
      <Skeleton className="aspect-[9/16] w-full max-w-80 rounded-lg" />
      <div className="flex flex-1 flex-col gap-5">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-28 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-72 w-full rounded-lg" />
      </div>
    </div>
  )
}

/** Detalhe do post (mapa §4.2): `/biblioteca/post/:id`. */
export function PostDetail({ id }: { id: string }) {
  const { companyId } = useWorkspace()
  const router = useRouter()
  const { toast } = useToast()
  usePostsRealtime(companyId)
  const query = usePost(companyId, id)
  const growth = usePostGrowth(companyId, id)
  const reanalyze = useReanalyzePosts()
  const del = useDeletePosts()
  const createFromSource = useCreateCardFromSource()
  const [confirming, setConfirming] = useState(false)
  const [creating, setCreating] = useState(false)
  const post = query.data
  const platform = usePlatformFilter()

  // Apagado aqui: o recarregamento já não acha o post, mas a tela está saindo para a Biblioteca.
  const leaving = del.isPending || del.isSuccess
  if (post === null && !leaving) notFound()

  function runReanalyze() {
    reanalyze.mutate(
      { postIds: [id] },
      {
        onSuccess: () => toast({ title: 'Reanálise iniciada', tone: 'success' }),
        onError: () => toast({ title: 'Não deu para reanalisar', description: 'Tente de novo em instantes.', tone: 'error' }),
      },
    )
  }

  async function createCard(p: PostDetailData) {
    setCreating(true)
    try {
      const card = await createFromSource.mutateAsync({ sourcePostId: p.id, title: cardTitleFor(p), format: cardFormatFor(p), platform: platformOf(p) })
      router.push(`/pipeline?card=${encodeURIComponent(card.id)}`)
    } catch {
      toast({ title: 'Não deu para criar o card', description: 'Tente de novo em instantes.', tone: 'error' })
      setCreating(false)
    }
  }

  function remove(p: PostDetailData) {
    const back = withPlatform(libraryReturnHref(p.account.kind), platform)
    del.mutate(
      { postIds: [p.id] },
      {
        onSuccess: () => {
          toast({ title: 'Post apagado', tone: 'success' })
          router.push(back)
        },
        onError: () => {
          setConfirming(false)
          toast({ title: 'Não deu para apagar', description: 'Tente de novo em instantes.', tone: 'error' })
        },
      },
    )
  }

  const linkedin = post ? platformOf(post) === 'linkedin' : false
  // Post de texto do LinkedIn não tem mídia: a coluna da capa some e o texto ocupa o lugar principal.
  const hasCover = post ? !(linkedin && mediaKind('linkedin', post.format) === 'text') : true
  const actions = post ? (
    <>
      {post.url && (
        <Button variant="outline" asChild>
          <a href={post.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden />
            Abrir no {PLATFORM_LABEL[platformOf(post)]}
          </a>
        </Button>
      )}
      <Button
        variant="outline"
        icon={RefreshCw}
        loading={reanalyze.isPending}
        disabled={post.analysis_status === 'pending'}
        onClick={runReanalyze}
      >
        Reanalisar
      </Button>
      <Button variant="ghost" icon={Trash2} onClick={() => setConfirming(true)} className="text-error hover:text-error">
        Apagar
      </Button>
      <Button icon={SquareKanban} loading={creating} onClick={() => void createCard(post)}>
        Criar card a partir deste post
      </Button>
    </>
  ) : null

  return (
    <>
      <PageHeader title="Detalhe do post" actions={actions} />
      <div className="flex flex-col gap-6 px-4 pt-5 pb-12 md:px-8">
        {query.isError ? (
          <p role="alert" className="text-caption text-error">
            Não conseguimos carregar o post. Recarregue a página.
          </p>
        ) : !post ? (
          <DetailSkeleton />
        ) : (
          <>
            <Breadcrumb post={post} />
            {linkedin ? (
              // LinkedIn: o texto é a peça principal e a mídia, quando existe, vem logo abaixo dele.
              <div className="flex min-w-0 flex-col gap-5">
                <PostIdentity post={post} />
                <PostText text={post.caption} />
                {hasCover && (
                  <div className="w-full max-w-80">
                    <PostCover post={post} />
                  </div>
                )}
                <PostMetrics post={post} />
                <OutlierPanel post={post} />
                <SnapshotChart snapshots={post.snapshots} />
                {!growth.isError && <GrowthCurve points={growth.data} />}
                <OfficialPostMetrics snapshots={post.snapshots} format={post.format} />
              </div>
            ) : (
              <div className="grid items-start gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
                <div className="mx-auto flex w-full max-w-80 flex-col gap-4 lg:mx-0">
                  <PostCover post={post} />
                  <CaptionCard caption={post.caption} />
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                  <PostIdentity post={post} />
                  <PostMetrics post={post} />
                  <OutlierPanel post={post} />
                  <SnapshotChart snapshots={post.snapshots} />
                  {!growth.isError && <GrowthCurve points={growth.data} />}
                <OfficialPostMetrics snapshots={post.snapshots} format={post.format} />
                </div>
              </div>
            )}
            <AnalysisSections post={post} onReanalyze={runReanalyze} reanalyzing={reanalyze.isPending} />
            <ConfirmDialog
              open={confirming}
              onOpenChange={setConfirming}
              title="Apagar 1 post?"
              description={`O post de ${accountLabel({ platform: platformOf(post), handle: post.account.handle })} será apagado, junto com as análises e métricas. Cards da pipeline que usam este post como fonte perdem o link. Não é possível desfazer.`}
              confirmLabel="Apagar post"
              confirmIcon={Trash2}
              destructive
              loading={del.isPending}
              onConfirm={() => remove(post)}
            />
          </>
        )}
      </div>
    </>
  )
}
