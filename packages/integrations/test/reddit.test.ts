import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createRedditSource, normalizeRedditPost } from '../src/reddit/apify.js'

const items: any[] = JSON.parse(
  readFileSync(new URL('../fixtures/reddit-top.json', import.meta.url), 'utf8'),
)
const firstPost = items.find((i) => i.dataType === 'post')

describe('normalizeRedditPost', () => {
  it('normaliza post do Reddit (upVotes → score, numberOfComments)', () => {
    const p = normalizeRedditPost(firstPost)!
    expect(p).toEqual({
      externalId: firstPost.parsedId,
      subreddit: 'entrepreneur',
      title: firstPost.title,
      body: firstPost.body,
      score: firstPost.upVotes,
      numComments: firstPost.numberOfComments,
      url: firstPost.url,
      postedAt: new Date(firstPost.createdAt),
    })
  })

  it('itens que não são post → null', () => {
    for (const i of items.filter((x) => x.dataType !== 'post')) {
      expect(normalizeRedditPost(i)).toBeNull()
    }
    expect(normalizeRedditPost(null)).toBeNull()
  })

  it('score negativo é preservado; body vazio vira null; externalId cai para id', () => {
    const neg = items.find((i) => i.upVotes < 0)
    expect(normalizeRedditPost(neg)!.score).toBe(neg.upVotes)
    expect(normalizeRedditPost({ ...firstPost, body: '' })!.body).toBeNull()
    expect(normalizeRedditPost({ ...firstPost, parsedId: undefined })!.externalId).toBe(firstPost.id)
  })

  it('subreddit sai em minúsculas', () => {
    expect(normalizeRedditPost({ ...firstPost, parsedCommunityName: 'EntrePreneur' })!.subreddit).toBe(
      'entrepreneur',
    )
  })

  it('post malformado lança erro', () => {
    expect(() => normalizeRedditPost({ ...firstPost, createdAt: 'lixo' })).toThrow(/malformado/)
    expect(() => normalizeRedditPost({ ...firstPost, title: undefined })).toThrow(/malformado/)
  })
})

describe('createRedditSource', () => {
  it('uma execução só com startUrls por subreddit, maxItems e skipComments', async () => {
    const runActor = vi.fn().mockResolvedValue(items)
    const src = createRedditSource('tok', { runActor })
    const posts = await src.fetchTop(['entrepreneur', 'marketing'], 3)
    expect(runActor).toHaveBeenCalledTimes(1)
    const [token, actor, input] = runActor.mock.calls[0]!
    expect(token).toBe('tok')
    expect(actor).toBe('trudax/reddit-scraper-lite')
    expect(input).toMatchObject({
      startUrls: [
        { url: 'https://www.reddit.com/r/entrepreneur/top/?t=day' },
        { url: 'https://www.reddit.com/r/marketing/top/?t=day' },
      ],
      maxItems: 6,
      maxPostCount: 3,
      skipComments: true,
      skipUserPosts: true,
      skipCommunity: true,
      includeMediaLinks: true,
    })
    expect(posts).toHaveLength(items.filter((i) => i.dataType === 'post').length)
  })

  it('sem subreddits não chama o actor', async () => {
    const runActor = vi.fn()
    expect(await createRedditSource('t', { runActor }).fetchTop([], 3)).toEqual([])
    expect(runActor).not.toHaveBeenCalled()
  })
})
