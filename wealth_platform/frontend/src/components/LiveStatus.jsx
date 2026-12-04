/**
 * Whether prices are live, paused or failing, with a button to pause them.
 * Prices update every few seconds, so people need a way to stop that (WCAG 2.2.2).
 */
export default function LiveStatus({ live }) {
  const { liveAt, failed, paused, setPaused } = live
  const time = liveAt ? liveAt.toLocaleTimeString() : ''
  const showFailure = failed && !paused

  let state = 'is-live'
  if (paused) state = 'is-paused'
  else if (showFailure) state = 'is-failed'

  return (
    <div className="live-status">
      <p className={`live-pill ${state}`}>
        <i aria-hidden="true" />
        {paused && 'Paused'}
        {!paused && !showFailure && `Live${time ? ` · ${time}` : ''}`}
        {/* Announced once when refreshes start failing, not on every tick. */}
        <span role="status">
          {showFailure && (time ? `Prices from ${time}. Retrying.` : 'Prices not loaded. Retrying.')}
        </span>
      </p>
      <button type="button" className="live-toggle" onClick={() => setPaused(!paused)}>
        {paused ? 'Resume' : 'Pause'}
      </button>
    </div>
  )
}
