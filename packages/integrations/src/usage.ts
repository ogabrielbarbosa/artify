/**
 * Custo de cada chamada paga (Apify e Gemini). As integrações emitem; quem liga o ouvinte (a api, ao
 * subir os workers) grava em `usage_event`. Sem ouvinte (MCP, testes), nada acontece.
 */
export type UsageEvent =
  | {
      provider: 'apify'
      operation: 'actor'
      /** actorId */
      sku: string
      /** runId */
      externalId: string
      /** `usageTotalUsd` do run: o que o Apify cobra, eventos dos actors pagos inclusos. */
      costUsd: number | null
    }
  | {
      provider: 'gemini'
      operation: 'structured' | 'search' | 'embed' | 'image'
      /** Modelo */
      sku: string
      inputTokens: number
      /** candidates + thoughts: o Gemini cobra os dois como saída. */
      outputTokens: number
      cachedTokens: number
      /** Buscas do Google Search grounding. */
      searchQueries: number
      /** Imagens geradas (operation 'image'); padrão 0. */
      images?: number
    }

type Listener = (e: UsageEvent) => void

let listener: Listener | null = null

export function setUsageListener(fn: Listener | null): void {
  listener = fn
}

/** Nunca lança: registrar custo não pode derrubar a chamada que gerou o custo. */
export function emitUsage(e: UsageEvent): void {
  if (!listener) return
  try {
    listener(e)
  } catch (err) {
    console.warn('usage: o ouvinte de custo falhou', err)
  }
}
