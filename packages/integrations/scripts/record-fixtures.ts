/**
 * Grava fixtures reais do Instagram em fixtures/ (custa < US$ 0,30 no Apify).
 * Uso: APIFY_TOKEN=... IG_PRIVATE_HANDLE=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts
 * Sobrescreve as fixtures sintéticas. Ajuste os handles abaixo se quiser.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { runActor } from '../src/apify/client.js'

// Modo Instagram oficial (C2): IG_OFFICIAL_TOKEN=<token de usuário do Instagram> grava ig-profile-stats,
// ig-media-list e os insights de um reel e de um post de feed em fixtures/official/ e termina.
// Só grava: nunca roda em teste. O token não entra em nenhum arquivo.
const IG_OFFICIAL_TOKEN = process.env.IG_OFFICIAL_TOKEN
if (IG_OFFICIAL_TOKEN) {
  const { createInstagramOfficial } = await import('../src/official/instagram.js')
  const { MEDIA_METRICS, mediaMetricsFor } = await import('../src/official/instagram-insights.js')
  const oOut = new URL('../fixtures/official/', import.meta.url)
  const oSave = (name: string, data: unknown) => {
    writeFileSync(new URL(`${name}.json`, oOut), JSON.stringify(data, null, 2) + '\n')
    console.log('gravado', name)
  }
  const ig = createInstagramOfficial(IG_OFFICIAL_TOKEN)
  const stats = await ig.request<Record<string, unknown>>('GET', '/me', {
    fields: 'user_id,username,name,followers_count,follows_count,media_count',
  })
  oSave('ig-profile-stats', stats)
  const list = await ig.request<{ data?: Record<string, unknown>[] }>('GET', `/${String(stats.user_id)}/media`, {
    fields: 'id,shortcode,permalink,timestamp,caption,media_type,media_product_type,thumbnail_url,media_url',
    limit: 25,
  })
  oSave('ig-media-list', list)
  const media = list.data ?? []
  const kind = (m: Record<string, unknown>) =>
    mediaMetricsFor({ mediaType: String(m.media_type), mediaProductType: (m.media_product_type as string | null) ?? null })
  const reel = media.find((m) => kind(m) === MEDIA_METRICS.REELS)
  const feed = media.find((m) => kind(m) === MEDIA_METRICS.FEED)
  if (reel) oSave('ig-insights-reel', await ig.request('GET', `/${String(reel.id)}/insights`, { metric: MEDIA_METRICS.REELS.join(',') }))
  if (feed) oSave('ig-insights-feed', await ig.request('GET', `/${String(feed.id)}/insights`, { metric: MEDIA_METRICS.FEED.join(',') }))
  console.log('uso da cota:', ig.usage())
  process.exit(0)
}

const token = process.env.APIFY_TOKEN
if (!token) throw new Error('APIFY_TOKEN é obrigatório')

// Modo tendências: TWEET_QUERY="claude code min_faves:100" grava tweets-search.json e github-trending.html e termina.
const TWEET_QUERY = process.env.TWEET_QUERY
if (TWEET_QUERY) {
  const tOut = new URL('../fixtures/', import.meta.url)
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const tweets = await runActor(token, 'apidojo/tweet-scraper', {
    searchTerms: [TWEET_QUERY],
    maxItems: 10,
    sort: 'Top',
    start: day(-1),
    end: day(0),
    includeSearchTerms: true,
  })
  writeFileSync(new URL('tweets-search.json', tOut), JSON.stringify(tweets, null, 2) + '\n')
  const res = await fetch('https://github.com/trending?since=daily', { headers: { accept: 'text/html' } })
  if (!res.ok) throw new Error(`GitHub Trending respondeu ${res.status}`)
  writeFileSync(new URL('github-trending.html', tOut), await res.text())
  console.log('gravado tweets-search e github-trending')
  process.exit(0)
}

// Modo LinkedIn: LI_HANDLE=maria-silva grava li-profile, li-posts, li-post-single e li-document-manifest e termina.
const LI_HANDLE = process.env.LI_HANDLE
if (LI_HANDLE) {
  const liOut = new URL('../fixtures/', import.meta.url)
  const liSave = (name: string, data: unknown) => {
    writeFileSync(new URL(`${name}.json`, liOut), JSON.stringify(data, null, 2) + '\n')
    console.log('gravado', name)
  }
  const profileUrl = `https://www.linkedin.com/in/${LI_HANDLE}`
  liSave(
    'li-profile',
    await runActor(token, 'harvestapi/linkedin-profile-scraper', {
      profileScraperMode: 'Profile details no email ($4 per 1k)',
      queries: [profileUrl],
    }),
  )
  const liPosts = await runActor<Record<string, any>>(token, 'harvestapi/linkedin-profile-posts', {
    targetUrls: [profileUrl],
    maxPosts: 10,
    includeReposts: false,
    includeQuotePosts: false,
  })
  liSave('li-posts', liPosts)
  const firstUrl = liPosts[0]?.shareLinkedinUrl ?? liPosts[0]?.linkedinUrl
  if (firstUrl) {
    liSave('li-post-single', await runActor(token, 'harvestapi/linkedin-profile-posts', { targetUrls: [firstUrl], maxPosts: 1 }))
  }
  const manifestUrl = liPosts.find((p) => p.document?.manifestUrl)?.document.manifestUrl
  if (manifestUrl) liSave('li-document-manifest', await (await fetch(manifestUrl)).json())
  else console.warn('AVISO: nenhum post com documento; li-document-manifest não foi regravado')
  console.warn('Revise as fixtures gravadas: o campo de vídeo e o formato do manifest ainda não foram confirmados.')
  process.exit(0)
}

const ACTOR = 'apify/instagram-scraper'
const PUBLIC_HANDLE = 'ogabarbosa'
const PRIVATE_HANDLE = process.env.IG_PRIVATE_HANDLE
if (!PRIVATE_HANDLE) throw new Error('IG_PRIVATE_HANDLE é obrigatório (um perfil privado real)')
const MISSING_HANDLE = 'usuario_que_nao_existe_xyz_0001'
const url = (h: string) => `https://www.instagram.com/${h}/`
const out = new URL('../fixtures/', import.meta.url)

const save = (name: string, data: unknown) => {
  writeFileSync(new URL(`${name}.json`, out), JSON.stringify(data, null, 2) + '\n')
  console.log('gravado', name)
}

const details = (h: string) =>
  runActor(token, ACTOR, { directUrls: [url(h)], resultsType: 'details', resultsLimit: 1 })

mkdirSync(out, { recursive: true })
save('ig-profile-public', await details(PUBLIC_HANDLE))
save('ig-profile-private', await details(PRIVATE_HANDLE))
const scraper = (h: string) => runActor(token, 'apify/instagram-profile-scraper', { usernames: [h] })
save('ig-profile-scraper-public', await scraper(PUBLIC_HANDLE))
save('ig-profile-scraper-private', await scraper(PRIVATE_HANDLE))
save('ig-profile-notfound', await details(MISSING_HANDLE))

const posts = await runActor<Record<string, any>>(token, ACTOR, {
  directUrls: [url(PUBLIC_HANDLE)],
  resultsType: 'posts',
  resultsLimit: 10,
})
const types = new Set(posts.map((p) => p.type))
for (const t of ['Video', 'Sidecar', 'Image']) {
  if (!types.has(t)) console.warn(`AVISO: nenhum post do tipo ${t}; escolha outro perfil`)
}
save('ig-posts', posts)
save(
  'ig-reels',
  await runActor(token, ACTOR, { directUrls: [url(PUBLIC_HANDLE)], resultsType: 'reels', resultsLimit: 2 }),
)

const first = posts[0]
if (first?.url) {
  save(
    'ig-post-single',
    await runActor(token, ACTOR, { directUrls: [first.url], resultsType: 'posts', resultsLimit: 1 }),
  )
}

// Curtidas ocultas: usa um post real se houver, senão deriva de um existente.
const hidden = posts.find((p) => p.likesCount === -1)
const source = hidden ?? posts.find((p) => p.type === 'Image') ?? first
if (source) save('ig-post-hidden-likes', [{ ...source, likesCount: -1 }])

// Reddit: uma execução só, igual à do createRedditSource (top do dia, sem comentários).
const REDDIT_SUBS = ['entrepreneur', 'marketing']
const redditItems = await runActor(token, 'trudax/reddit-scraper-lite', {
  startUrls: REDDIT_SUBS.map((s) => ({ url: `https://www.reddit.com/r/${s}/top/?t=day` })),
  maxItems: REDDIT_SUBS.length * 3,
  maxPostCount: 3,
  skipComments: true,
  skipUserPosts: true,
  skipCommunity: false, // mantém um item não-post na fixture
  includeMediaLinks: true,
})
save('reddit-top', redditItems)
