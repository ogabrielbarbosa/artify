import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createSql, type Sql } from '@repo/db'
import { databaseUrl } from '@repo/db/testing'
import {
  normalizeIgPost,
  normalizeIgProfile,
  normalizeLiProfile,
  createLinkedInSource,
  normalizeRedditPost,
  normalizeTweet,
  parseGithubTrending,
  type AI,
  type Platform,
  type PlatformSource,
  type Post,
  type Profile,
  type RedditPost,
  type RedditSource,
  type TrendingRepo,
  type TrendsSource,
  type Tweet,
} from '@repo/integrations'
import type { AvatarStore } from '../src/avatars.js'
import type { JobDeps, QueueName } from '../src/deps.js'

// Fixtures do @repo/integrations (sintéticas, nomes de campo reais do actor),
// passadas pelos mesmos normalizers da produção.
const fixture = (name: string): unknown[] =>
  JSON.parse(readFileSync(new URL(`../../integrations/fixtures/${name}.json`, import.meta.url), 'utf8'))

export const fixtureProfile = (): Profile => normalizeIgProfile(fixture('ig-profile-public')[0])!
export const fixturePosts = (): Post[] => fixture('ig-posts').map(normalizeIgPost)
export const fixtureRedditPosts = (): RedditPost[] =>
  fixture('reddit-top')
    .map(normalizeRedditPost)
    .filter((p): p is RedditPost => p !== null)

export const fixtureTweets = (): Tweet[] =>
  fixture('tweets-search')
    .map(normalizeTweet)
    .filter((t): t is Tweet => t !== null)
export const fixtureRepos = (): TrendingRepo[] =>
  parseGithubTrending(readFileSync(new URL('../../integrations/fixtures/github-trending.html', import.meta.url), 'utf8'))

export const fixtureLiProfile = (): Profile => normalizeLiProfile(fixture('li-profile')[0])!

/** Posts do LinkedIn (texto, imagem, documento, vídeo) pelo adaptador de produção, com Apify e manifesto do documento simulados. */
export async function fixtureLiPosts(): Promise<Post[]> {
  const manifest = JSON.parse(
    readFileSync(new URL('../../integrations/fixtures/li-document-manifest.json', import.meta.url), 'utf8'),
  )
  const source = createLinkedInSource('fake-token', {
    runActor: async () => fixture('li-posts'),
    fetch: (async () => ({ ok: true, status: 200, json: async () => manifest })) as unknown as typeof fetch,
  })
  return source.fetchPosts('maria-silva', { limit: 20 })
}

export const FIXED_NOW = new Date('2026-10-14T12:00:00.000Z')

/** Uma conexão privilegiada (superuser local) com o drizzle acoplado, como em produção. */
let shared: Sql | undefined
export function testSql(): Sql {
  shared ??= createSql(databaseUrl, { onnotice: () => {} })
  return shared
}
export async function endTestSql(): Promise<void> {
  await shared?.end()
  shared = undefined
}

export type FakeSource = PlatformSource & {
  calls: { fetchProfile: string[]; fetchPosts: { handle: string; limit: number; newerThan?: Date }[]; fetchPost: string[] }
}
export type FakeInstagram = FakeSource

/** Serve as fixtures. Ignora `newerThan` de propósito: o handler tem de descartar o que vier fora da janela. */
export function fakeSource(
  platform: Platform,
  opts: { profile?: Profile | null; posts?: Post[]; post?: Post | null } = {},
): FakeSource {
  const calls: FakeSource['calls'] = { fetchProfile: [], fetchPosts: [], fetchPost: [] }
  return {
    platform,
    calls,
    async fetchProfile(handle) {
      calls.fetchProfile.push(handle)
      return opts.profile === undefined ? { ...fixtureProfile(), handle } : opts.profile
    },
    async fetchPosts(handle, { limit, newerThan }) {
      calls.fetchPosts.push({ handle, limit, ...(newerThan ? { newerThan } : {}) })
      return (opts.posts ?? fixturePosts()).slice(0, limit)
    },
    async fetchPost(url) {
      calls.fetchPost.push(url)
      return opts.post === undefined ? (fixturePosts()[0] ?? null) : opts.post
    },
  }
}

export function fakeInstagram(opts: { profile?: Profile | null; posts?: Post[]; post?: Post | null } = {}): FakeSource {
  return fakeSource('instagram', opts)
}

export function fakePlatforms(o: { instagram?: FakeSource; linkedin?: FakeSource } = {}): {
  instagram: FakeSource
  linkedin: FakeSource
} {
  return { instagram: o.instagram ?? fakeInstagram(), linkedin: o.linkedin ?? fakeSource('linkedin') }
}

export function fakeReddit(posts: RedditPost[] = fixtureRedditPosts()): RedditSource {
  return {
    async fetchTop() {
      return posts
    },
  }
}

export function fakeAI(
  opts: {
    structured?: AI['structured']
    embed?: AI['embed']
    searchWeb?: AI['searchWeb']
    generateImage?: AI['generateImage']
    analysisModel?: string
  } = {},
): AI {
  return {
    analysisModel: opts.analysisModel ?? 'fake-model',
    structured:
      opts.structured ??
      (async () => {
        throw new Error('fakeAI.structured não configurado')
      }),
    embed: opts.embed ?? (async () => Array.from({ length: 1536 }, () => 0)),
    searchWeb:
      opts.searchWeb ??
      (async () => {
        throw new Error('fakeAI.searchWeb não configurado')
      }),
    generateImage:
      opts.generateImage ??
      (async () => {
        throw new Error('fakeAI.generateImage não configurado')
      }),
  }
}

export type FakeTrends = TrendsSource & {
  calls: {
    searchTweets: { queries: string[]; since: string; until: string; perQuery: number }[]
    fetchGithubTrending: string[][]
  }
}

/** Tweets e repos das fixtures (mesmos normalizers da produção); `failTweets`/`failGithub` fazem a fonte lançar. */
export function fakeTrends(
  opts: { tweets?: Tweet[]; repos?: TrendingRepo[]; failTweets?: boolean; failGithub?: boolean } = {},
): FakeTrends {
  const calls: FakeTrends['calls'] = { searchTweets: [], fetchGithubTrending: [] }
  return {
    calls,
    async searchTweets(a) {
      calls.searchTweets.push(a)
      if (opts.failTweets) throw new Error('fakeTrends: tweets falharam')
      return opts.tweets ?? fixtureTweets()
    },
    async fetchGithubTrending(languages) {
      calls.fetchGithubTrending.push(languages)
      if (opts.failGithub) throw new Error('fakeTrends: github falhou')
      return opts.repos ?? fixtureRepos()
    },
  }
}

export type FakeAvatars = AvatarStore & {
  reads: string[]
  downloads: string[]
  puts: { path: string; contentType: string; bucket?: string }[]
}

/** Storage em memória: `download` devolve bytes fixos (ou lança com `failDownload`); `put` só registra. */
export function fakeAvatars(opts: { failDownload?: boolean; readBytes?: Uint8Array | null } = {}): FakeAvatars {
  const downloads: string[] = []
  const reads: string[] = []
  const puts: FakeAvatars['puts'] = []
  return {
    reads,
    downloads,
    async read(path) {
      reads.push(path)
      return opts.readBytes ?? null
    },
    puts,
    async download(url) {
      downloads.push(url)
      if (opts.failDownload) throw new Error('fakeAvatars: download falhou')
      return { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' }
    },
    async put(path, _bytes, contentType, bucket) {
      puts.push(bucket ? { bucket, path, contentType } : { path, contentType })
    },
    publicUrl(bucket, path) {
      return `https://storage.test/storage/v1/object/public/${bucket}/${path}`
    },
  }
}

export type EnqueueCall = { queue: QueueName; data: any }

export type FakeDeps = JobDeps & {
  platforms: { instagram: FakeSource; linkedin: FakeSource }
  /** Atalho para `platforms.instagram`. */
  instagram: FakeSource
  avatars: FakeAvatars
  enqueued: EnqueueCall[]
}

export function fakeDeps(
  overrides: Partial<Omit<JobDeps, 'platforms' | 'avatars'>> & {
    instagram?: FakeSource
    linkedin?: FakeSource
    platforms?: { instagram: FakeSource; linkedin: FakeSource }
    avatars?: FakeAvatars
  } = {},
): FakeDeps {
  const enqueued: EnqueueCall[] = []
  const { instagram: ig, linkedin: li, platforms: given, ...rest } = overrides
  const platforms = given ?? fakePlatforms({ ...(ig ? { instagram: ig } : {}), ...(li ? { linkedin: li } : {}) })
  return {
    sql: testSql(),
    platforms,
    instagram: platforms.instagram,
    reddit: fakeReddit(),
    trends: fakeTrends(),
    ai: fakeAI(),
    avatars: fakeAvatars(),
    enqueue: async (queue, data) => {
      enqueued.push({ queue, data })
    },
    now: () => FIXED_NOW,
    tmpDir: tmpdir(),
    ...rest,
    enqueued,
  }
}

// D — mídia do card: Storage em memória.
export type FakeCardMediaStore = import('../src/card-media.js').CardMediaStore & {
  objects: Map<string, { bytes: Uint8Array; mime: string }>
  calls: { method: string; args: unknown[] }[]
}
export function fakeCardMediaStore(): FakeCardMediaStore {
  const objects = new Map<string, { bytes: Uint8Array; mime: string }>()
  const calls: { method: string; args: unknown[] }[] = []
  const rec = (method: string, args: unknown[]) => calls.push({ method, args })
  return {
    objects,
    calls,
    async createUploadUrl(path) {
      rec('createUploadUrl', [path])
      return { url: `https://storage.test/upload/${path}?token=t`, token: 't', expiresAt: new Date(Date.now() + 7200_000) }
    },
    async createDownloadUrl(path, ttl) {
      rec('createDownloadUrl', [path, ttl])
      return `https://storage.test/sign/${path}?ttl=${ttl}`
    },
    async stat(path) {
      rec('stat', [path])
      const o = objects.get(path)
      return o ? { bytes: o.bytes.length, mime: o.mime } : null
    },
    async open(path, range) {
      rec('open', [path, range])
      const o = objects.get(path)
      if (!o) throw new Error(`fake storage: ${path} não existe`)
      const slice = range ? o.bytes.slice(range.start, range.end + 1) : o.bytes
      return new Response(slice as Uint8Array<ArrayBuffer>).body!
    },
    async put(path, bytes, mime) {
      rec('put', [path, bytes.length, mime])
      objects.set(path, { bytes, mime })
    },
    async remove(paths) {
      rec('remove', [paths])
      for (const p of paths) objects.delete(p)
    },
  }
}
