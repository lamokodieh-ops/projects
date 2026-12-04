/**
 * Number formatting and chart text. No Vite or React imports, so `npm test` can run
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

/**
 * Words for what a net worth chart shows: the change from the first point to the last,
 * and the low and high. This is the chart's text alternative. Points need total_value
 * and a label (a date or a time).
 */
export function describeNetWorth(points) {
  const series = points.filter((p) => Number.isFinite(p.total_value))
  if (series.length < 2) return null

  const start = series[0]
  const end = series[series.length - 1]
  const low = series.reduce((a, b) => (b.total_value < a.total_value ? b : a))
  const high = series.reduce((a, b) => (b.total_value > a.total_value ? b : a))
  const diff = end.total_value - start.total_value
  const pct = start.total_value ? Math.abs(diff / start.total_value) * 100 : 0

  let change = 'No change'
  if (Math.abs(diff) >= 0.005) {
    // A few dollars on a large balance rounds to 0.00%, which reads as no change. Leave it out then.
    const share = pct >= 0.005 ? ` (${pct.toFixed(2)}%)` : ''
    change = `${diff > 0 ? 'Up' : 'Down'} ${formatUsd(Math.abs(diff))}${share}`
  }

  return {
    summary: `${change} since ${start.label}.`,
    detail:
      `From ${formatUsd(start.total_value)} (${start.label}) to ${formatUsd(end.total_value)} (${end.label}). ` +
      `Lowest ${formatUsd(low.total_value)} (${low.label}). Highest ${formatUsd(high.total_value)} (${high.label}).`,
  }
}
