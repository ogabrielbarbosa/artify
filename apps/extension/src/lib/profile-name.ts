/** Nome de exibição do perfil aberto (vira o `displayName` da pessoa no autor.ai); null se não achar. */
export function profileDisplayName(doc: Document, platform: 'instagram' | 'linkedin'): string | null {
  if (platform === 'instagram') {
    // "Maria Dev (@maria.dev) • Fotos e vídeos do Instagram"
    const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? ''
    const m = /^(.+?)\s*\(@[^)]+\)/.exec(og)
    return m ? m[1]!.trim() : null
  }
  const h1 = doc.querySelector('main h1, h1')?.textContent?.trim()
  return h1 || null
}
