import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatPct, formatUsd } from '../api'
import { describeNetWorth, netWorthAxis } from '../format'
import LiveStatus from '../components/LiveStatus'
import LiveValue from '../components/LiveValue'
import { useLivePrices } from '../hooks/useLivePrices'

// One series per chart, so one colour. Checked against the panel surface with the dataviz validator.
const CHART = '#c8913a'

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div
      style={{
        background: '#122c27',
        border: '1px solid rgba(196,165,116,0.25)',
        padding: '0.55rem 0.75rem',
        borderRadius: 8,
        fontSize: 13,
      }}
    >
      <div style={{ fontWeight: 600 }}>{formatUsd(payload[0].value)}</div>
      <div style={{ color: '#9aaba4' }}>{label}</div>
    </div>
  )
}

export default function Dashboard() {
  const [bootstrapSummary, setBootstrapSummary] = useState(null)
  const [bootstrapHoldings, setBootstrapHoldings] = useState([])
  const [recent, setRecent] = useState([])
  const [history, setHistory] = useState([])
  const [spending, setSpending] = useState([])
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [chartMode, setChartMode] = useState('live')

  const load = useCallback(async () => {
    const [dash, trends] = await Promise.all([api.dashboard(), api.trends()])
    setBootstrapSummary(dash.summary)
    setBootstrapHoldings(dash.holdings)
    setRecent(dash.recent_transactions)
    setHistory(
      trends.net_worth.map((s) => ({
        ...s,
        label: new Date(s.recorded_at).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        }),
      })),
    )
    setSpending(trends.spending_by_category)
    setReady(true)
    return dash
  }, [])

  const live = useLivePrices({ enabled: ready && !error })

  useEffect(() => {
    let cancelled = false
    load().catch((err) => {
      if (!cancelled) setError(err.message)
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const summary = live.summary || bootstrapSummary
  const holdings = live.holdings.length ? live.holdings : bootstrapHoldings
  const allocation = live.allocation

  // Seed allocation from holdings if live hasn't returned yet
  const pieData = useMemo(() => {
    if (allocation.length) return allocation
    const map = {}
    holdings.forEach((h) => {
      map[h.asset_class] = (map[h.asset_class] || 0) + h.market_value
    })
    return Object.entries(map).map(([asset_class, amount]) => ({ asset_class, amount }))
  }, [allocation, holdings])

  // Ranked largest first, with each class's share of the total
  const allocationRows = useMemo(() => {
    const total = pieData.reduce((sum, a) => sum + (a.amount || 0), 0) || 1
    return [...pieData]
      .sort((a, b) => b.amount - a.amount)
      .map((a) => ({ ...a, share: (100 * a.amount) / total }))
  }, [pieData])

  // Until two live points arrive, the chart shows the 90-day history, and says so.
  const showingLive = chartMode === 'live' && live.intraday.length > 1
  const chartData = showingLive ? live.intraday : history
  const chartTitle = showingLive ? 'Live net worth' : '90-day trend'
  const axis = useMemo(() => netWorthAxis(chartData.map((p) => p.total_value)), [chartData])
  // The chart's text alternative: a visible summary, and the full description on the SVG.
  const trend = useMemo(() => describeNetWorth(chartData), [chartData])

  if (error) return <p className="error" role="alert">{error}</p>
  if (!summary) return <p style={{ color: 'var(--muted)' }}>Loading portfolio…</p>

  // bootstrap may not include holdings array when from summary-only — handle
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p>Values update every few seconds while markets are open. After hours you see the last price.</p>
        </div>
        <LiveStatus live={live} />
      </header>

      <section className="stats">
        <div className="stat">
          <div className="label">Net worth</div>
          <div className="value">
            <LiveValue value={summary.total_value} />
          </div>
        </div>
        <div className="stat">
          <div className="label">Invested</div>
          <div className="value">
            <LiveValue value={summary.invested_value} />
          </div>
        </div>
        <div className="stat">
          <div className="label">Cash</div>
          <div className="value mono">{formatUsd(summary.cash_balance)}</div>
        </div>
        <div className="stat">
          <div className="label">Unrealized P/L</div>
          <div className="value">
            <LiveValue value={summary.unrealized_pl} />
          </div>
          <div className={`delta ${summary.unrealized_pl >= 0 ? 'up' : 'down'}`}>
            {summary.unrealized_pl >= 0 ? 'Gain' : 'Loss'} vs cost basis
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h2>{chartTitle}</h2>
            <div className="chart-toggle" role="group" aria-label="Chart range">
              <button
                type="button"
                className={chartMode === 'live' ? 'active' : ''}
                aria-pressed={chartMode === 'live'}
                onClick={() => setChartMode('live')}
              >
                Live
              </button>
              <button
                type="button"
                className={chartMode === 'history' ? 'active' : ''}
                aria-pressed={chartMode === 'history'}
                onClick={() => setChartMode('history')}
              >
                90d
              </button>
            </div>
          </div>
          {trend && <p className="panel-note">{trend.summary}</p>}
          <div className="chart-wrap">
            <ResponsiveContainer>
              <AreaChart
                data={chartData}
                title={showingLive ? 'Live net worth chart' : 'Net worth chart, last 90 days'}
                desc={trend ? `${trend.summary} ${trend.detail}` : 'Not enough points to draw yet.'}
              >
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#9aaba4', fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis
                  tick={{ fill: '#9aaba4', fontSize: 11 }}
                  tickFormatter={axis.format}
                  ticks={axis.ticks}
                  domain={axis.domain}
                  width={60}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'rgba(232, 238, 233, 0.35)', strokeWidth: 1 }} />
                <Area
                  type="monotone"
                  dataKey="total_value"
                  stroke={CHART}
                  fill={CHART}
                  fillOpacity={0.1}
                  strokeWidth={2}
                  activeDot={{ r: 4, fill: CHART, stroke: '#122c27', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel">
          <h2 id="allocation-title">Allocation</h2>
          <p className="panel-note">Share of what you hold, by asset class.</p>
          <ul className="alloc" aria-labelledby="allocation-title">
            {allocationRows.map((a) => (
              <li key={a.asset_class} className="alloc-row">
                <span className="alloc-name">{a.asset_class}</span>
                <span className="alloc-figures mono">
                  {formatUsd(a.amount)} <span className="alloc-share">{a.share.toFixed(1)}%</span>
                </span>
                <span className="alloc-track" aria-hidden="true">
                  <span className="alloc-bar" style={{ width: `${Math.max(a.share, 0.5)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="grid-2">
        <div className="panel">
          <h2>Top holdings</h2>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Top holdings table">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Price</th>
                  <th>Value</th>
                  <th>P/L</th>
                </tr>
              </thead>
              <tbody>
                {holdings.slice(0, 6).map((h) => (
                  <tr key={h.id}>
                    <td>
                      <strong>{h.symbol}</strong>
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>{h.name}</div>
                    </td>
                    <td>
                      <LiveValue value={h.current_price} />
                    </td>
                    <td>
                      <LiveValue value={h.market_value} />
                    </td>
                    <td className={`mono ${h.unrealized_pl >= 0 ? 'delta up' : 'delta down'}`}>
                      {formatUsd(h.unrealized_pl)} ({formatPct(h.unrealized_pl_pct)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <h2>Spending by category</h2>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Spending by category table">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {spending.length === 0 && (
                  <tr>
                    <td colSpan={2} style={{ color: 'var(--muted)' }}>
                      No expenses in the last 90 days.
                    </td>
                  </tr>
                )}
                {spending.map((s) => (
                  <tr key={s.category}>
                    <td>{s.category}</td>
                    <td className="mono">{formatUsd(s.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2 style={{ marginTop: '1.5rem' }}>Recent activity</h2>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent activity table">
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Detail</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.id}>
                    <td style={{ textTransform: 'capitalize' }}>{t.kind}</td>
                    <td>
                      {t.description || t.category}
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                        {new Date(t.occurred_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="mono">{formatUsd(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  )
}
