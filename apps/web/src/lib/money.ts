const usd = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' })
const usdSmall = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
})

/** 3.6 → "US$ 3,60"; abaixo de 1 centavo, até 4 casas (0.0042 → "US$ 0,0042"); nulo → "—". */
export function formatUsd(n: number | null): string {
  if (n === null) return '—'
  return n !== 0 && Math.abs(n) < 0.01 ? usdSmall.format(n) : usd.format(n)
}
