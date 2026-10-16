/**
 * Grava fixtures reais do Instagram em fixtures/ (custa < US$ 0,30 no Apify).
 * Uso: APIFY_TOKEN=... IG_PRIVATE_HANDLE=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts
 * Sobrescreve as fixtures sintéticas. Ajuste os handles abaixo se quiser.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { runActor } from '../src/apify/client.js'

const token = process.env.APIFY_TOKEN
if (!token) throw new Error('APIFY_TOKEN é obrigatório')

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
