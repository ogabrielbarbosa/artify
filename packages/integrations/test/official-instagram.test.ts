import { describe, expect, it } from 'vitest'
import { OfficialApiError } from '../src/official/errors.js'
import {
  createInstagramOAuth,
  createInstagramOfficial,
  IG_COMMENTS_MAX_PER_MEDIA,
  IG_GRAPH_VERSION,
  INSTAGRAM_SCOPES,
} from '../src/official/instagram.js'
import { fakeFetch, formOf, officialFixture } from './official-fetch.js'

const TOKEN = 'IGQ-fixture-token'
const G = `https://graph.instagram.com/${IG_GRAPH_VERSION}`
const oauthOpts = { appId: 'app-1', appSecret: 'secret-1', redirectUri: 'https://api.test/v1/connections/instagram/callback' }

describe('createInstagramOAuth', () => {
  it('authorizeUrl pede os 4 escopos sem login do Facebook', () => {
    const u = new URL(createInstagramOAuth(oauthOpts).authorizeUrl('st-1'))
    expect(u.origin + u.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(u.searchParams.get('client_id')).toBe('app-1')
    expect(u.searchParams.get('redirect_uri')).toBe(oauthOpts.redirectUri)
    expect(u.searchParams.get('response_type')).toBe('code')
    expect(u.searchParams.get('scope')).toBe(INSTAGRAM_SCOPES.join(','))
    expect(u.searchParams.get('state')).toBe('st-1')
    expect(u.searchParams.get('enable_fb_login')).toBe('false')
  })

  it('exchangeCode tira o #_ e manda o form', async () => {
    const f = fakeFetch([['POST https://api.instagram.com/oauth/access_token', { json: officialFixture('ig-oauth-token') }]])
    const r = await createInstagramOAuth({ ...oauthOpts, fetch: f.fetch }).exchangeCode('abc#_')
    expect(formOf(f.calls[0]!)).toEqual({
      client_id: 'app-1',
      client_secret: 'secret-1',
      grant_type: 'authorization_code',
      redirect_uri: oauthOpts.redirectUri,
      code: 'abc',
    })
    expect(r).toEqual({
      shortLivedToken: 'IGQ-short-fixture-token',
      appScopedUserId: '9001001001',
      permissions: [...INSTAGRAM_SCOPES],
    })
  })

  it('aceita a resposta plana da troca', async () => {
    const flat = { access_token: 't', user_id: 12, permissions: ['instagram_business_basic'] }
    const f = fakeFetch([['oauth/access_token', { json: flat }]])
    const r = await createInstagramOAuth({ ...oauthOpts, fetch: f.fetch }).exchangeCode('x')
    expect(r).toEqual({ shortLivedToken: 't', appScopedUserId: '12', permissions: ['instagram_business_basic'] })
  })

  it('exchangeLongLived e refresh', async () => {
    const f = fakeFetch([
      ['GET https://graph.instagram.com/access_token', { json: officialFixture('ig-long-lived') }],
      ['GET https://graph.instagram.com/refresh_access_token', { json: officialFixture('ig-long-lived') }],
    ])
    const o = createInstagramOAuth({ ...oauthOpts, fetch: f.fetch })
    expect(await o.exchangeLongLived('short')).toEqual({ accessToken: TOKEN, expiresIn: 5183944 })
    expect(f.calls[0]!.url.searchParams.get('grant_type')).toBe('ig_exchange_token')
    expect(f.calls[0]!.url.searchParams.get('client_secret')).toBe('secret-1')
    expect(f.calls[0]!.url.searchParams.get('access_token')).toBe('short')
    await o.refresh(TOKEN)
    expect(f.calls[1]!.url.searchParams.get('grant_type')).toBe('ig_refresh_token')
  })

  it('erro da troca vira OfficialApiError sem o segredo', async () => {
    const f = fakeFetch([
      ['oauth/access_token', { status: 400, json: { error_type: 'OAuthException', code: 400, error_message: 'bad code' } }],
    ])
    const err = await createInstagramOAuth({ ...oauthOpts, fetch: f.fetch })
      .exchangeCode('abc')
      .catch((e) => e)
    expect(err).toBeInstanceOf(OfficialApiError)
    expect(JSON.stringify(err) + err.message).not.toContain('secret-1')
  })
})

describe('createInstagramOfficial', () => {
  const client = (routes: Parameters<typeof fakeFetch>[0]) => {
    const f = fakeFetch(routes)
    return { ig: createInstagramOfficial(TOKEN, { fetch: f.fetch }), calls: f.calls }
  }

  it('me() pede os campos e manda o token por access_token', async () => {
    const { ig, calls } = client([[`GET ${G}/me`, { json: officialFixture('ig-me') }]])
    expect(await ig.me()).toEqual({
      userId: '17841400000000001',
      username: 'ogabarbosa',
      name: 'Gabriel Barbosa',
      accountType: 'MEDIA_CREATOR',
      profilePictureUrl: 'https://scontent.cdninstagram.com/p.jpg',
    })
    expect(calls[0]!.url.searchParams.get('fields')).toBe('user_id,username,name,account_type,profile_picture_url')
    expect(calls[0]!.url.searchParams.get('access_token')).toBe(TOKEN)
  })

  it('createContainer de reel, item e carrossel', async () => {
    const { ig, calls } = client([[`POST ${G}/1784/media`, { json: officialFixture('ig-container') }]])
    expect(await ig.createContainer('1784', { kind: 'reel', videoUrl: 'https://s/v.mp4', caption: 'oi' })).toEqual({
      containerId: '17889000000000001',
    })
    expect(formOf(calls[0]!)).toEqual({
      media_type: 'REELS',
      video_url: 'https://s/v.mp4',
      caption: 'oi',
      share_to_feed: 'true',
      access_token: TOKEN,
    })
    await ig.createContainer('1784', { kind: 'reel', videoUrl: 'v', caption: 'c', coverUrl: 'https://s/c.jpg' })
    expect(formOf(calls[1]!).cover_url).toBe('https://s/c.jpg')
    await ig.createContainer('1784', { kind: 'carousel_image', imageUrl: 'https://s/1.jpg' })
    expect(formOf(calls[2]!)).toEqual({ is_carousel_item: 'true', image_url: 'https://s/1.jpg', access_token: TOKEN })
    await ig.createContainer('1784', { kind: 'carousel', children: ['a', 'b'], caption: 'c' })
    expect(formOf(calls[3]!)).toEqual({ media_type: 'CAROUSEL', children: 'a,b', caption: 'c', access_token: TOKEN })
  })

  it.each([
    ['in-progress', 'IN_PROGRESS'],
    ['finished', 'FINISHED'],
    ['error', 'ERROR'],
    ['expired', 'EXPIRED'],
    ['published', 'PUBLISHED'],
  ])('getContainer %s', async (file, status) => {
    const fx = officialFixture(`ig-container-status-${file}`)
    const { ig, calls } = client([[`GET ${G}/c1`, { json: fx }]])
    expect(await ig.getContainer('c1')).toEqual({ status, detail: fx.status })
    expect(calls[0]!.url.searchParams.get('fields')).toBe('status_code,status')
  })

  it('publishContainer, getMedia, listRecentMedia e getPublishingLimit', async () => {
    const { ig, calls } = client([
      [`POST ${G}/1784/media_publish`, { json: officialFixture('ig-media-publish') }],
      [`GET ${G}/1784/media`, { json: officialFixture('ig-media-list') }],
      [`GET ${G}/1784/content_publishing_limit`, { json: officialFixture('ig-publishing-limit') }],
      [`GET ${G}/179`, { json: officialFixture('ig-media') }],
    ])
    expect(await ig.publishContainer('1784', 'c1')).toEqual({ mediaId: '17920000000000001' })
    expect(formOf(calls[0]!).creation_id).toBe('c1')
    const m = await ig.getMedia('17920000000000001')
    expect(m).toMatchObject({
      id: '17920000000000001',
      shortcode: 'DQx1AbCdEfG',
      permalink: 'https://www.instagram.com/reel/DQx1AbCdEfG/',
      caption: 'Legenda do reel\n\n#ia',
      mediaType: 'VIDEO',
      mediaProductType: 'REELS',
    })
    expect(m.timestamp).toEqual(new Date('2026-10-23T21:00:05Z'))
    const list = await ig.listRecentMedia('1784', 25)
    expect(list).toHaveLength(2)
    expect(list[1]!.mediaProductType).toBe('FEED')
    expect(list[1]!.thumbnailUrl).toBeNull()
    const listCall = calls.find((c) => c.url.pathname.endsWith('/1784/media'))!
    expect(listCall.url.searchParams.get('limit')).toBe('25')
    expect(await ig.getPublishingLimit('1784')).toEqual({ used: 3, total: 100 })
  })

  it('request cru acrescenta o token', async () => {
    const { ig, calls } = client([[`GET ${G}/x`, { json: { ok: 1 } }]])
    expect(await ig.request('GET', '/x', { a: 1 })).toEqual({ ok: 1 })
    expect(calls[0]!.url.searchParams.get('a')).toBe('1')
    expect(calls[0]!.url.searchParams.get('access_token')).toBe(TOKEN)
  })

  it('erro 190/463 vira auth sem o token', async () => {
    const { ig } = client([[`GET ${G}/me`, { status: 400, json: officialFixture('ig-error-190-463') }]])
    const err = await ig.me().catch((e) => e)
    expect(err).toBeInstanceOf(OfficialApiError)
    expect(err.kind).toBe('auth')
    expect(err.subcode).toBe('463')
    expect(err.message + JSON.stringify(err)).not.toContain(TOKEN)
  })

  it('limite de publicação vira rate_limited', async () => {
    const { ig } = client([[`POST ${G}/1/media`, { status: 400, json: officialFixture('ig-error-2207042') }]])
    const err = await ig.createContainer('1', { kind: 'carousel_image', imageUrl: 'x' }).catch((e) => e)
    expect(err.kind).toBe('rate_limited')
    expect(err.userMessage).toBe('Você atingiu o limite de publicações.')
  })

  it('falha de rede é transitória e sem a URL', async () => {
    const ig = createInstagramOfficial(TOKEN, {
      fetch: (async () => {
        throw new TypeError(`fetch failed ${G}/me?access_token=${TOKEN}`)
      }) as typeof fetch,
    })
    const err = await ig.me().catch((e) => e)
    expect(err.kind).toBe('transient')
    expect(err.message + JSON.stringify(err)).not.toContain(TOKEN)
  })
})

describe('E — comentários', () => {
  const client = (routes: Parameters<typeof fakeFetch>[0]) => {
    const f = fakeFetch(routes)
    return { ig: createInstagramOfficial(TOKEN, { fetch: f.fetch }), calls: f.calls }
  }
  const MEDIA = '17920000000000001'

  it('listComments pede os campos, segue paging.next e achata as respostas', async () => {
    const { ig, calls } = client([
      ['after=b', { json: officialFixture('ig-comments-page2') }],
      [`GET ${G}/${MEDIA}/comments`, { json: officialFixture('ig-comments-page1') }],
    ])
    const list = await ig.listComments(MEDIA)
    expect(calls).toHaveLength(2)
    const first = calls[0]!.url
    expect(first.searchParams.get('fields')).toBe(
      'id,text,timestamp,like_count,hidden,from{id,username},username,replies{id,text,timestamp,like_count,hidden,from{id,username},username}',
    )
    expect(first.searchParams.get('limit')).toBe('50')
    expect(first.searchParams.get('access_token')).toBe(TOKEN)
    expect(list.map((c) => c.id)).toEqual([
      '18010000000000001',
      '18010000000000002',
      '18010000000000003',
      '18010000000000004',
      '18010000000000005',
    ])
    expect(list[0]).toEqual({
      id: '18010000000000001',
      text: 'Como conecta o Claude no WhatsApp?',
      timestamp: new Date('2026-10-22T10:00:00Z'),
      likeCount: 7,
      hidden: false,
      fromId: '9001',
      username: 'ana.dev',
      parentId: null,
    })
    expect(list[1]!.parentId).toBe('18010000000000001')
    expect(list[3]).toMatchObject({ hidden: true, fromId: null, username: 'carla' })
  })

  it('teto de 500 por mídia: não pede a próxima página', async () => {
    const many = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: String(start + i),
        text: 'comentário de teste',
        timestamp: '2026-10-22T10:00:00+0000',
        like_count: 0,
        hidden: false,
        username: 'u',
      }))
    let page = 0
    const { ig, calls } = client([
      [
        'comments',
        () => {
          page++
          return { json: { data: many(page * 1000, 250), paging: { next: `${G}/${MEDIA}/comments?after=p${page}` } } }
        },
      ],
    ])
    const list = await ig.listComments(MEDIA)
    expect(list).toHaveLength(IG_COMMENTS_MAX_PER_MEDIA)
    expect(calls).toHaveLength(2)
  })

  it('listRecentMedia traz comments_count (ausente vira null)', async () => {
    const { ig, calls } = client([[`GET ${G}/1784/media`, { json: officialFixture('ig-media-list') }]])
    const list = await ig.listRecentMedia('1784', 100)
    expect(list[0]!.commentsCount).toBe(12)
    expect(list[1]!.commentsCount).toBeNull()
    expect(calls[0]!.url.searchParams.get('fields')).toContain('comments_count')
  })

  it('token recusado no listComments vira auth sem vazar o token', async () => {
    const { ig } = client([[`GET ${G}/${MEDIA}/comments`, { status: 400, json: officialFixture('ig-error-190-463') }]])
    const err = await ig.listComments(MEDIA).catch((e) => e)
    expect(err).toBeInstanceOf(OfficialApiError)
    expect(err.kind).toBe('auth')
    expect(err.message + JSON.stringify(err)).not.toContain(TOKEN)
  })
})
