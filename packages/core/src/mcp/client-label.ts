// Módulo puro: entra no `@repo/core/mcp-prompts` para o web usar a mesma regra.

/**
 * Rótulo do cliente para `origin_detail`: contém "chatgpt"/"openai" → `ChatGPT`;
 * contém "claude" → `Claude`; senão o nome recebido; sem nome → `fallback`
 * (no MCP, o `client_id`).
 */
export function clientLabel(name: string | null | undefined, fallback: string): string {
  const n = name?.trim()
  if (!n) return fallback
  const lower = n.toLowerCase()
  if (lower.includes('chatgpt') || lower.includes('openai')) return 'ChatGPT'
  if (lower.includes('claude')) return 'Claude'
  return n
}
