const SP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Dia civil em São Paulo (`YYYY-MM-DD`): o "hoje" da pesquisa, não o do UTC. */
export function saoPauloDate(d: Date): string {
  return SP.format(d)
}

/** Soma `n` dias a uma data `YYYY-MM-DD` (negativo volta). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
