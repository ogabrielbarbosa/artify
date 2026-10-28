import { pageProfile } from './detect'

export type FollowingRow = { handle: string; name: string | null; avatar: string | null; el: HTMLElement }

/** O modal aberto (o Instagram monta um `[role=dialog]` por cima do perfil). */
export function findFollowingDialog(doc: Document): Element | null {
  return doc.querySelector('[role="dialog"]')
}

/** Handle do link se ele aponta para um perfil (`/<handle>/`); hashtags, posts e afins → null. */
function handleOf(a: HTMLAnchorElement): string | null {
  const href = a.getAttribute('href')
  if (!href) return null
  const url = new URL(href, 'https://www.instagram.com')
  if (url.pathname.split('/').filter(Boolean).length !== 1) return null
  return pageProfile(url.href)?.handle ?? null
}

/** Menor ancestral do link que também contém outro conteúdo da linha (foto + @ + nome). */
function rowOf(a: HTMLAnchorElement, handle: string, dialog: Element): HTMLElement {
  let el: HTMLElement = a
  while (el.parentElement && el.parentElement !== dialog) {
    const parent = el.parentElement
    // Subiu demais: o pai já tem links de outro perfil.
    const others = [...parent.querySelectorAll('a')].some((x) => {
      const h = handleOf(x)
      return h !== null && h !== handle
    })
    if (others) break
    el = parent
    // Já tem a foto e o nome (ou o botão "Seguindo"): é a linha, mesmo com o modal de um perfil só.
    if (el.querySelector('img') && (nameOf(el) !== null || el.querySelector('button'))) break
  }
  return el
}

/** Nome exibido na linha: o primeiro texto fora dos links. */
function nameOf(row: HTMLElement): string | null {
  for (const span of row.querySelectorAll('span')) {
    if (span.closest('a')) continue
    const t = span.textContent?.trim()
    if (t) return t
  }
  return null
}

/** Perfis visíveis no modal Seguindo, na ordem, sem repetir e sem o dono. */
export function readFollowing(dialog: Element, owner: string): FollowingRow[] {
  const seen = new Set<string>([owner.toLowerCase()])
  const rows: FollowingRow[] = []
  for (const a of dialog.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const handle = handleOf(a)
    if (!handle || seen.has(handle)) continue
    seen.add(handle)
    const el = rowOf(a, handle, dialog)
    rows.push({ handle, name: nameOf(el), avatar: el.querySelector('img')?.getAttribute('src') ?? null, el })
  }
  return rows
}

/** O elemento do modal que rola (o Instagram carrega mais linhas quando ele chega ao fim). */
export function scrollContainer(dialog: Element): HTMLElement | null {
  for (const el of dialog.querySelectorAll<HTMLElement>('*')) {
    const overflow = (el.style.overflowY || getComputedStyle(el).overflowY) ?? ''
    if (overflow === 'auto' || overflow === 'scroll') return el
  }
  return null
}
