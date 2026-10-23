/**
 * Freio da prévia do visual (renderiza na hora com sharp): até `limit` por
 * minuto por usuário, janela deslizante em memória (uma instância da api).
 */
export function createPreviewLimiter(limit = 30, now: () => number = Date.now) {
  const hits = new Map<string, number[]>()
  return (userId: string): boolean => {
    const t = now()
    const recent = (hits.get(userId) ?? []).filter((x) => t - x < 60_000)
    if (recent.length >= limit) {
      hits.set(userId, recent)
      return false
    }
    recent.push(t)
    hits.set(userId, recent)
    return true
  }
}
