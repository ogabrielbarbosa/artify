import { PostDetail } from '@/components/library/PostDetail'

/** Detalhe do post (mapa §4.2). Os dados vêm no cliente, pela company do workspace. */
export default async function PostPage({ params }: PageProps<'/biblioteca/post/[id]'>) {
  const { id } = await params
  return <PostDetail id={id} />
}
