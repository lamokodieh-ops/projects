/**
 * Number formatting for the dashboard. No Vite or React imports, so `npm test` can run
 * these with Node's built-in test runner.
 */

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})
const wholeUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

export function formatUsd(n) {
  return usd.format(n ?? 0)
}

export function formatPct(n) {
  const sign = n > 0 ? '+' : ''
  return `${sign}${(n ?? 0).toFixed(2)}%`
}

/**
 * Y-axis ticks for a net worth chart, and labels that tell them apart.
 *
 * Rounding every label to thousands made the live chart, which moves by a few dollars,
 * read "$91k" on all five lines. The step here is the smallest 1, 2 or 5 times a power
 * of ten that needs at most maxTicks lines, and the labels keep just enough decimals to
 * show it. A flat series gets a $10 band so the line sits in the middle, not on the edge.
 */
export function netWorthAxis(values, maxTicks = 6) {
  const finite = values.filter(Number.isFinite)
  if (finite.length === 0) return { domain: ['auto', 'auto'], ticks: undefined, format: formatUsd }

  let min = Math.min(...finite)
  let max = Math.max(...finite)
  if (max - min < 10) {
    const mid = (min + max) / 2
    min = mid - 5
    max = mid + 5
  }

  // A tiny tolerance keeps float noise such as 47.000000001 from adding a line.
  const firstIndex = (s) => Math.floor(min / s + 1e-9)
  const lastIndex = (s) => Math.ceil(max / s - 1e-9)
  const base = 10 ** Math.floor(Math.log10((max - min) / maxTicks))
  const step = [1, 10, 100]
    .flatMap((p) => [1, 2, 5].map((m) => m * p * base))
    .find((s) => lastIndex(s) - firstIndex(s) + 1 <= maxTicks)
  const first = firstIndex(step)
  const last = lastIndex(step)
  const ticks = []
  for (let i = first; i <= last; i += 1) ticks.push(Number((i * step).toFixed(6)))

  // Thousands with 0, 1 or 2 decimals while the step is at least $10, whole dollars below that.
  const decimals = 3 - Math.floor(Math.log10(step))
  const format =
    decimals > 2
      ? (v) => wholeUsd.format(v)
      : (v) => `$${(v / 1000).toFixed(Math.max(0, decimals))}k`

  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks, format }
}
