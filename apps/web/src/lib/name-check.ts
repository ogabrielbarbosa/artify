/** Sem acento, minúsculas, só letras e espaço. */
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const words = (s: string) => new Set(s.split(' ').filter((w) => w.length >= 3))

/**
 * F — dois nomes parecem da mesma pessoa? Bate se houver uma palavra de 3+
 * letras em comum (ou os nomes normalizados forem iguais). Sem dado para
 * comparar (nulo, vazio ou sem palavra de 3+ letras), não acusa: `true`.
 */
export function sameName(a: string | null, b: string | null): boolean {
  const x = normalize(a ?? '')
  const y = normalize(b ?? '')
  if (!x || !y || x === y) return true
  const wx = words(x)
  const wy = words(y)
  if (wx.size === 0 || wy.size === 0) return true
  for (const w of wx) if (wy.has(w)) return true
  return false
}
