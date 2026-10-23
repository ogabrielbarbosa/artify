# Fixtures do Instagram (sintéticas)

**Estes arquivos são sintéticos.** Foram montados à mão a partir da saída documentada do
actor `apify/instagram-scraper` (nomes de campo e formas: `type`, `shortCode`, `ownerUsername`,
`childPosts[]`, `videoPlayCount`, `igPlayCount`, `videoViewCount`, `likesCount`, `private`, ...).
Nenhum dado é real; URLs e ids são inventados. Podem não refletir esquisitices do mundo real
(campos ausentes, formatos novos) até serem regravadas.

| Arquivo | Conteúdo |
|---|---|
| `ig-profile-public.json` | `resultsType: 'details'` de perfil público |
| `ig-profile-private.json` | idem, com `private: true` |
| `ig-profile-notfound.json` | item de erro (`error`, `errorDescription`) |
| `ig-posts.json` | 10 posts: Video, Sidecar e Image |
| `ig-reels.json` | **real**: 2 reels de `resultsType: 'reels'` (aba Reels; reel fora do grid só vem assim) |
| `ig-post-single.json` | post único por link |
| `ig-post-hidden-likes.json` | `likesCount: -1` (curtidas ocultas) |

## Regravar com dados reais

Custa menos de US$ 0,30 no Apify:

```bash
APIFY_TOKEN=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts
```

Sobrescreve os arquivos acima. Se nenhum post real tiver curtidas ocultas, o script
deriva `ig-post-hidden-likes.json` trocando `likesCount` por `-1`.

## Reddit (sintético)

`reddit-top.json` segue a saída documentada de `trudax/reddit-scraper-lite` (`id`, `parsedId`,
`parsedCommunityName`, `dataType`, `upVotes`, `numberOfComments`, `createdAt`, ...): 2 subreddits
× 3 posts, mais um item `community` e um `comment` (que o normalizador descarta). Um post tem
`upVotes` negativo (legítimo no Reddit). Não foi gravado com token real; o script de gravação
(`scripts/record-fixtures.ts`) também cobre o Reddit.

## LinkedIn (sintético)

`li-*.json` seguem o output inferido dos actors `harvestapi/linkedin-profile-scraper` e
`harvestapi/linkedin-profile-posts` (nomes de campo reais; dados e URLs inventados).

| Arquivo | Conteúdo |
|---|---|
| `li-profile.json` | perfil com experiência, formação, skills, site da empresa |
| `li-profile-notfound.json` | item de erro (perfil inexistente) |
| `li-posts.json` | 5 itens: texto, 2 imagens, documento, vídeo e um repost (descartado pelo normalizador) |
| `li-post-single.json` | post único por link |
| `li-document-manifest.json` | manifest do documento, com 25 páginas |

Não confirmados: o campo de vídeo (a fixture usa `postVideo.videoUrl`; o parser também
aceita `video` e `url`/`streamUrl`) e a forma do manifest (a fixture usa
`{ perResolutions: [{ width, height, imageUrls }] }`; o parser aceita também `pages[]` e lista
de `{ imageUrls }`). Regravar: `APIFY_TOKEN=... LI_HANDLE=<handle> pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts`.

## Tendências: X e GitHub Trending (sintético)

| Arquivo | Conteúdo |
|---|---|
| `tweets-search.json` | saída do `apidojo/tweet-scraper` (`type`, `id`, `url`, `twitterUrl`, `text`, `fullText`, `author.userName`, `likeCount`, `retweetCount`, `replyCount`, `bookmarkCount`, `quoteCount`, `viewCount`, `createdAt` no formato do Twitter, `isRetweet`, `searchTerm`): 6 tweets em 2 `searchTerm` (um sem `fullText` nem `viewCount`), 1 retweet e 1 placeholder `{ noResults: true }` |
| `github-trending.html` | recorte da estrutura `article.Box-row` de `github.com/trending`: 4 repos, um sem descrição e um sem linguagem |

Dados inventados; só os nomes de campo e a estrutura do HTML seguem os reais. Regravar:
`APIFY_TOKEN=... TWEET_QUERY="claude code min_faves:100" pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts`
(grava `tweets-search.json` e `github-trending.html` e termina).

## Instagram oficial: insights (C2, sintético)

Em `official/`, com os nomes de campo reais da Instagram API with Instagram Login:
`ig-profile-stats.json` (`/me` com `followers_count`, `follows_count`, `media_count`),
`ig-insights-reel.json` e `ig-insights-feed.json` (`/{media-id}/insights`, forma `values[0].value`;
o do reel não traz `reels_skip_rate`, para o caso de métrica ausente), `ig-insights-total-value.json`
(forma `total_value.value`), `ig-error-80002.json` (limite de chamadas da conta) e
`ig-error-100-unsupported.json` (métrica sem suporte para a mídia). Os headers de uso
(`X-Business-Use-Case-Usage`, `X-App-Usage`) são montados nos testes. Para gravar reais
(nunca em teste; a Meta não cobra):

```bash
IG_OFFICIAL_TOKEN=... pnpm --filter @repo/integrations exec tsx scripts/record-fixtures.ts
```

Sobrescreve `ig-profile-stats`, `ig-media-list` e os dois `ig-insights-*`.
