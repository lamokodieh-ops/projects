/** Whether prices are live, or failing and showing the last good update. */
export default function LiveStatus({ live }) {
  const { liveAt, failed } = live
  const time = liveAt ? liveAt.toLocaleTimeString() : ''

  return (
    <div className="live-status">
      <p className={`live-pill ${failed ? 'is-failed' : 'is-live'}`}>
        <i aria-hidden="true" />
        {!failed && `Live${time ? ` · ${time}` : ''}`}
        {/* Announced once when refreshes start failing, not on every tick. */}
        <span role="status">
          {failed && (time ? `Prices from ${time}. Retrying.` : 'Prices not loaded. Retrying.')}
        </span>
      </p>
    </div>
  )
}
