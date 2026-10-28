import { describe, expect, it } from 'vitest'
import { profileDisplayName } from '../src/lib/profile-name'

const doc = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('profileDisplayName', () => {
  it('Instagram: og:title "Nome (@handle) • Instagram…" vence', () => {
    const d = doc(
      `<head><meta property="og:title" content="Maria Dev (@maria.dev) • Fotos e vídeos do Instagram"></head><body><header><h2>maria.dev</h2></header></body>`,
    )
    expect(profileDisplayName(d, 'instagram')).toBe('Maria Dev')
  })

  it('Instagram sem og:title → null (o h2 do header é o @, não o nome)', () => {
    const d = doc(`<body><header><h2>maria.dev</h2><section><span>Maria Dev</span></section></header></body>`)
    expect(profileDisplayName(d, 'instagram')).toBe(null)
  })

  it('LinkedIn: o h1 da página', () => {
    const d = doc(`<body><main><h1> João Silva </h1></main></body>`)
    expect(profileDisplayName(d, 'linkedin')).toBe('João Silva')
  })

  it('nada achado → null', () => {
    expect(profileDisplayName(doc('<body></body>'), 'linkedin')).toBeNull()
  })
})
