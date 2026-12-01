import { useId } from 'react';

export function ProgressBar({ value, max = 100, label, ariaLabel }) {
  const id = useId();
  const pct = max <= 0 ? 0 : Math.round((Math.min(max, Math.max(0, value)) / max) * 100);
  return (
    <div className="progress-wrap">
      {label ? (
        <span id={id} className="progress-wrap__label muted">
          {label}
        </span>
      ) : null}
      <div
        className="progress-track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${pct}%`}
        aria-label={ariaLabel || (label ? undefined : 'Progress')}
        aria-labelledby={!ariaLabel && label ? id : undefined}
      >
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
