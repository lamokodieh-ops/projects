import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'

const POLL_MS = 3000
const PAUSE_KEY = 'fortis_prices_paused'

function readPaused() {
  try {
    return sessionStorage.getItem(PAUSE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Polls /api/prices/refresh every few seconds for live mark-to-market updates.
 *
 * One request at a time: the next one starts POLL_MS after the last one ends, so a
 * slow API never has requests piling up. Polling stops while the tab is hidden and
 * while the user has paused it, and starts again right away when either ends.
 * `failed` is true while the latest refresh failed, so the page can say the prices
 * are not current instead of claiming to be live.
 */
export function useLivePrices({ enabled = true, onTick } = {}) {
  const [summary, setSummary] = useState(null)
  const [holdings, setHoldings] = useState([])
  const [allocation, setAllocation] = useState([])
  const [liveAt, setLiveAt] = useState(null)
  const [intraday, setIntraday] = useState([])
  const [failed, setFailed] = useState(false)
  const [paused, setPausedState] = useState(readPaused)
  const onTickRef = useRef(onTick)
  onTickRef.current = onTick

  // Remembered for this tab, so pausing on one page holds on the others.
  const setPaused = useCallback((value) => {
    setPausedState(value)
    try {
      sessionStorage.setItem(PAUSE_KEY, value ? '1' : '0')
    } catch {
      // Storage can be blocked, for example in private windows. Pausing still works on this page.
    }
  }, [])

  const tick = useCallback(async (maxCalls = 2) => {
    try {
      const data = await api.refreshPrices(maxCalls)
      const now = new Date()
      setSummary(data.summary)
      setHoldings(data.holdings)
      if (data.allocation) setAllocation(data.allocation)
      setLiveAt(now)
      setFailed(false)
      setIntraday((prev) => {
        const point = {
          total_value: data.summary.total_value,
          label: now.toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        }
        return [...prev.slice(-40), point]
      })
      onTickRef.current?.(data)
      return data
    } catch (err) {
      setFailed(true)
      throw err
    }
  }, [])

  useEffect(() => {
    if (!enabled || paused) return undefined
    let stopped = false
    let inFlight = false
    let timer = null

    async function run(maxCalls) {
      timer = null
      if (stopped || inFlight || document.hidden) return
      inFlight = true
      try {
        await tick(maxCalls)
      } catch {
        // tick() set `failed`, and the page shows it. Try again on the next round.
      }
      inFlight = false
      if (!stopped && !document.hidden) timer = setTimeout(run, POLL_MS, 2)
    }

    function onVisibilityChange() {
      if (document.hidden) {
        clearTimeout(timer)
        timer = null
      } else if (!timer && !inFlight) {
        run(2)
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    // First paint: fetch more quotes at once so the board is not stale.
    run(4)

    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled, paused, tick])

  return { summary, holdings, allocation, liveAt, intraday, failed, paused, setPaused, tick }
}
