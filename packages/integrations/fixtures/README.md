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
