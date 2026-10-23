import { describe, expect, it } from 'vitest'
import { OfficialApiError } from '../src/official/errors.js'
import {
  createLinkedInOAuth,
  createLinkedInOfficial,
  escapeLittleText,
  LINKEDIN_API_VERSION,
  LINKEDIN_SCOPES,
  type UploadSource,
} from '../src/official/linkedin.js'
import { fakeFetch, formOf, officialFixture } from './official-fetch.js'

const TOKEN = 'AQV-li-fixture-token'
const R = 'https://api.linkedin.com/rest'
const ME = 'urn:li:person:782bbtaQ'
const oauthOpts = { clientId: 'cid', clientSecret: 'csecret', redirectUri: 'http://localhost:8787/v1/connections/linkedin/callback' }

function source(bytes: number, mime = 'video/mp4') {
  const data = new Uint8Array(bytes).map((_, i) => i % 251)
  const ranges: { start: number; end: number }[] = []
  const src: UploadSource = {
    bytes,
    mime,
    async open(range) {
      if (range) ranges.push(range)
      const slice = range ? data.slice(range.start, range.end + 1) : data
      return new Response(slice).body!
    },
  }
  return { src, ranges, data }
}

describe('createLinkedInOAuth', () => {
  it('authorizeUrl com os escopos', () => {
    const u = new URL(createLinkedInOAuth(oauthOpts).authorizeUrl('st'))
    expect(u.origin + u.pathname).toBe('https://www.linkedin.com/oauth/v2/authorization')
    expect(u.searchParams.get('response_type')).toBe('code')
    expect(u.searchParams.get('client_id')).toBe('cid')
    expect(u.searchParams.get('redirect_uri')).toBe(oauthOpts.redirectUri)
    expect(u.searchParams.get('state')).toBe('st')
    expect(u.searchParams.get('scope')).toBe(LINKEDIN_SCOPES.join(' '))
  })

  it('exchangeCode e refresh', async () => {
    const f = fakeFetch([
      ['POST https://www.linkedin.com/oauth/v2/accessToken', { json: officialFixture('li-token') }],
    ])
    const o = createLinkedInOAuth({ ...oauthOpts, fetch: f.fetch })
    expect(await o.exchangeCode('abc')).toEqual({
      accessToken: TOKEN,
      expiresIn: 5183999,
      scopes: ['email', 'openid', 'profile', 'w_member_social'],
      refreshToken: null,
      refreshTokenExpiresIn: null,
    })
    expect(formOf(f.calls[0]!)).toEqual({
      grant_type: 'authorization_code',
      code: 'abc',
      redirect_uri: oauthOpts.redirectUri,
      client_id: 'cid',
      client_secret: 'csecret',
    })
    await o.refresh('rt-1')
    expect(formOf(f.calls[1]!)).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'rt-1' })
  })
})

describe('createLinkedInOfficial (rest)', () => {
  it('me() pelo userinfo com Bearer', async () => {
    const f = fakeFetch([['GET https://api.linkedin.com/v2/userinfo', { json: officialFixture('li-userinfo') }]])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    expect(await li.me()).toEqual({
      sub: '782bbtaQ',
      personUrn: ME,
      name: 'Gabriel Barbosa',
      email: 'gabriel@example.com',
      pictureUrl: 'https://media.licdn.com/p.jpg',
    })
    expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it('uploadImage inicializa e envia os bytes', async () => {
    const f = fakeFetch([
      [`POST ${R}/images?action=initializeUpload`, { json: officialFixture('li-images-init') }],
      ['PUT https://www.linkedin.com/dms-uploads/image-upload-1', { status: 201 }],
    ])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    const { src, data } = source(1000, 'image/jpeg')
    expect(await li.uploadImage(ME, src)).toEqual({ urn: 'urn:li:image:C4E10AQFoo' })
    const init = f.calls[0]!
    expect(init.headers.get('linkedin-version')).toBe(LINKEDIN_API_VERSION)
    expect(init.headers.get('x-restli-protocol-version')).toBe('2.0.0')
    expect(JSON.parse(init.body!)).toEqual({ initializeUploadRequest: { owner: ME } })
    expect(f.calls[1]!.bytes).toEqual(data)
  })

  it('uploadVideo envia por partes e finaliza com os ETags', async () => {
    let part = 0
    const f = fakeFetch([
      [`POST ${R}/videos?action=initializeUpload`, { json: officialFixture('li-videos-init') }],
      ['PUT https://www.linkedin.com/dms-uploads/video-part-', () => ({ status: 200, headers: { etag: `etag-${++part}` } })],
      [`POST ${R}/videos?action=finalizeUpload`, { status: 200 }],
    ])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    const { src, ranges } = source(9437184)
    expect(await li.uploadVideo(ME, src)).toEqual({ urn: 'urn:li:video:C5F10AQBar' })
    expect(JSON.parse(f.calls[0]!.body!)).toEqual({
      initializeUploadRequest: { owner: ME, fileSizeBytes: 9437184, uploadCaptions: false, uploadThumbnail: false },
    })
    expect(ranges).toEqual([
      { start: 0, end: 4194303 },
      { start: 4194304, end: 8388607 },
      { start: 8388608, end: 9437183 },
    ])
    expect(f.calls.filter((c) => c.method === 'PUT')).toHaveLength(3)
    expect(f.calls[2]!.bytes!.length).toBe(4194304)
    expect(JSON.parse(f.calls[4]!.body!)).toEqual({
      finalizeUploadRequest: {
        video: 'urn:li:video:C5F10AQBar',
        uploadToken: '',
        uploadedPartIds: ['etag-1', 'etag-2', 'etag-3'],
      },
    })
  })

  it('uploadDocument', async () => {
    const f = fakeFetch([
      [`POST ${R}/documents?action=initializeUpload`, { json: officialFixture('li-documents-init') }],
      ['PUT https://www.linkedin.com/dms-uploads/doc-upload-1', { status: 201 }],
    ])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    expect(await li.uploadDocument(ME, source(500, 'application/pdf').src)).toEqual({
      urn: 'urn:li:document:D5510AQBaz',
    })
  })

  it('getAssetStatus codifica a URN', async () => {
    const f = fakeFetch([[`GET ${R}/videos/urn%3Ali%3Avideo%3A1`, { json: officialFixture('li-asset-status') }]])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    expect(await li.getAssetStatus('urn:li:video:1')).toBe('AVAILABLE')
  })

  it('createPost text, multiImage e media', async () => {
    const f = fakeFetch([[`POST ${R}/posts`, { status: 201, headers: { 'x-restli-id': 'urn:li:share:7001' } }]])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch })
    expect(await li.createPost({ authorUrn: ME, commentary: 'Olá (mundo) #ia' })).toEqual({
      postUrn: 'urn:li:share:7001',
    })
    expect(JSON.parse(f.calls[0]!.body!)).toEqual({
      author: ME,
      commentary: 'Olá \\(mundo\\) #ia',
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    })
    await li.createPost({
      authorUrn: ME,
      commentary: 'x',
      content: { multiImage: { images: [{ id: 'urn:li:image:1' }, { id: 'urn:li:image:2' }] } },
    })
    expect(JSON.parse(f.calls[1]!.body!).content).toEqual({
      multiImage: { images: [{ id: 'urn:li:image:1' }, { id: 'urn:li:image:2' }] },
    })
    await li.createPost({ authorUrn: ME, commentary: 'x', content: { media: { id: 'urn:li:video:1', title: 'T' } } })
    expect(JSON.parse(f.calls[2]!.body!).content).toEqual({ media: { id: 'urn:li:video:1', title: 'T' } })
  })

  it('401 vira auth sem o token', async () => {
    const f = fakeFetch([['GET https://api.linkedin.com/v2/userinfo', { status: 401, json: officialFixture('li-error-401') }]])
    const err = await createLinkedInOfficial(TOKEN, { fetch: f.fetch })
      .me()
      .catch((e) => e)
    expect(err).toBeInstanceOf(OfficialApiError)
    expect(err.kind).toBe('auth')
    expect(err.message + JSON.stringify(err)).not.toContain(TOKEN)
  })
})

describe('createLinkedInOfficial (ugc)', () => {
  it('createPost text pela /v2/ugcPosts', async () => {
    const f = fakeFetch([['POST https://api.linkedin.com/v2/ugcPosts', { status: 201, headers: { 'x-restli-id': 'urn:li:share:9' } }]])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch, api: 'ugc' })
    expect(await li.createPost({ authorUrn: ME, commentary: 'oi' })).toEqual({ postUrn: 'urn:li:share:9' })
    const body = JSON.parse(f.calls[0]!.body!)
    expect(body.author).toBe(ME)
    expect(body.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text).toBe('oi')
    expect(body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory).toBe('NONE')
    expect(body.visibility).toEqual({ 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' })
  })

  it('uploadImage pelo registerUpload', async () => {
    const f = fakeFetch([
      [
        'POST https://api.linkedin.com/v2/assets?action=registerUpload',
        {
          json: {
            value: {
              uploadMechanism: {
                'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': { uploadUrl: 'https://up/1' },
              },
              asset: 'urn:li:digitalmediaAsset:A1',
            },
          },
        },
      ],
      ['PUT https://up/1', { status: 201 }],
    ])
    const li = createLinkedInOfficial(TOKEN, { fetch: f.fetch, api: 'ugc' })
    expect(await li.uploadImage(ME, source(10, 'image/png').src)).toEqual({ urn: 'urn:li:digitalmediaAsset:A1' })
    expect(JSON.parse(f.calls[0]!.body!).registerUploadRequest.recipes).toEqual([
      'urn:li:digitalmediaRecipe:feedshare-image',
    ])
  })

  it('documento indisponível', async () => {
    const li = createLinkedInOfficial(TOKEN, { fetch: fakeFetch([]).fetch, api: 'ugc' })
    const err = await li.uploadDocument(ME, source(10, 'application/pdf').src).catch((e) => e)
    expect(err).toBeInstanceOf(OfficialApiError)
    expect(err.kind).toBe('invalid')
    expect(err.code).toBe('document_unavailable')
  })
})

describe('escapeLittleText', () => {
  it('escapa os reservados e deixa #', () => {
    expect(escapeLittleText('a (b) @c #d *e*')).toBe('a \\(b\\) \\@c #d \\*e\\*')
    expect(escapeLittleText('\\ | { } [ ] < > _ ~')).toBe('\\\\ \\| \\{ \\} \\[ \\] \\< \\> \\_ \\~')
  })
})
