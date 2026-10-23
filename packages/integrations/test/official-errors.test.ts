import { describe, expect, it } from 'vitest'
import {
  instagramError,
  linkedinError,
  networkError,
  OfficialApiError,
  redactSecrets,
} from '../src/official/errors.js'

describe('redactSecrets', () => {
  it('tira access_token, client_secret, code e Bearer', () => {
    const out = redactSecrets(
      'GET /me?access_token=abc&client_secret=xyz&code=123 header Authorization: Bearer tok.en-9',
    )
    for (const s of ['abc', 'xyz', '=123', 'tok.en-9']) expect(out).not.toContain(s)
    expect(out).toContain('access_token=[redacted]')
    expect(out).toContain('client_secret=[redacted]')
    expect(out).toContain('code=[redacted]')
    expect(out).toContain('Bearer [redacted]')
  })

  it('tira o token em JSON', () => {
    const out = redactSecrets('{"access_token":"IGQ-secret","refresh_token":"r1"}')
    expect(out).not.toContain('IGQ-secret')
    expect(out).not.toContain('r1"')
  })
})

const ig = (code: number, subcode?: number, status = 400) =>
  instagramError(status, { error: { message: 'x', code, ...(subcode ? { error_subcode: subcode } : {}) } })

describe('instagramError', () => {
  it.each([
    [190, 463, 'auth'],
    [190, 460, 'auth'],
    [190, 458, 'auth'],
    [10, undefined, 'permission'],
    [200, undefined, 'permission'],
    [299, undefined, 'permission'],
    [4, undefined, 'rate_limited'],
    [17, undefined, 'rate_limited'],
    [32, undefined, 'rate_limited'],
    [613, undefined, 'rate_limited'],
    [9, undefined, 'rate_limited'],
    [9007, 2207042, 'rate_limited'],
    [100, undefined, 'invalid'],
    [36003, 2207026, 'invalid'],
    [1, undefined, 'transient'],
    [2, undefined, 'transient'],
  ])('code %s / subcode %s → %s', (code, subcode, kind) => {
    const e = ig(code, subcode)
    expect(e).toBeInstanceOf(OfficialApiError)
    expect(e.kind).toBe(kind)
    expect(e.platform).toBe('instagram')
    expect(e.code).toBe(String(code))
    expect(e.subcode).toBe(subcode === undefined ? null : String(subcode))
  })

  it('HTTP 5xx sem corpo é transitório', () => {
    expect(instagramError(502, null).kind).toBe('transient')
  })

  it('userMessage é redigido', () => {
    const e = instagramError(400, {
      error: { code: 100, error_user_msg: 'bad access_token=IGQ-secret' },
    })
    expect(e.userMessage).toBe('bad access_token=[redacted]')
  })
})

describe('linkedinError', () => {
  it.each([
    [401, 'auth'],
    [403, 'permission'],
    [404, 'not_found'],
    [429, 'rate_limited'],
    [400, 'invalid'],
    [422, 'invalid'],
    [409, 'transient'],
    [503, 'transient'],
  ])('HTTP %s → %s', (status, kind) => {
    const e = linkedinError(status, { serviceErrorCode: 65600, message: 'Invalid access token', status })
    expect(e.kind).toBe(kind)
    expect(e.platform).toBe('linkedin')
    expect(e.code).toBe('65600')
  })

  it('usa code quando não há serviceErrorCode', () => {
    expect(linkedinError(400, { code: 'INVALID_PARAM', message: 'm' }).code).toBe('INVALID_PARAM')
  })
})

describe('networkError', () => {
  it('é transitório e não guarda URL', () => {
    const e = networkError('linkedin', new TypeError('fetch failed https://x?access_token=abc'))
    expect(e.kind).toBe('transient')
    expect(e.status).toBe(0)
    expect(e.message).not.toContain('abc')
    expect(JSON.stringify(e)).not.toContain('abc')
  })
})
