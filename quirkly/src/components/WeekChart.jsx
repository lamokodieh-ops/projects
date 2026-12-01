/** Shared weekly completion bar chart */

export function WeekChart({ series, ariaLabel = 'Last seven days completion rate' }) {
  const summary = series.map((c) => `${c.label} ${c.pct}%`).join(', ');
  // Label only the best day; every value is in the aria-label and each bar's title
  const peak = Math.max(0, ...series.map((c) => c.pct));
  return (
    <div className="week-chart" role="img" aria-label={`${ariaLabel}. ${summary}`}>
      {series.map((cell, i) => {
        const height = cell.pct <= 0 ? 0 : Math.max(8, cell.pct);
        return (
          <div key={i} className="week-chart__col">
            <div className="week-chart__track">
              {peak > 0 && cell.pct === peak ? (
                <span className="week-chart__value" style={{ bottom: `calc(${Math.max(8, cell.pct)}% + 4px)` }}>
                  {cell.pct}%
                </span>
              ) : null}
              <div
                className={`week-chart__bar${cell.pct <= 0 ? ' week-chart__bar--empty' : ''}`}
                style={{ height: cell.pct <= 0 ? '3px' : `${height}%` }}
                title={`${cell.label}: ${cell.pct}%`}
              />
            </div>
            <span className="week-chart__label">{cell.label}</span>
          </div>
        );
      })}
    </div>
  );
}
