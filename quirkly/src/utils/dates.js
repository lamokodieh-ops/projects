/**
 * YYYY-MM-DD for the user's own calendar day.
 * toISOString() would give the UTC day, which is tomorrow on a US evening and
 * makes addDays() skip a day east of UTC.
 */
export function toISODate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s) {
  const [y, m, day] = s.split('-').map(Number);
  return new Date(y, m - 1, day);
}

export function addDays(iso, n) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Monday-based ISO week: YYYY-Www */
export function weekKey(iso) {
  const d = parseISODate(iso);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  const y = d.getFullYear();
  const start = new Date(y, 0, 1);
  // Round, because a day with a clock change is 23 or 25 hours long
  const diff = Math.round((d - start) / 86400000);
  const w = Math.floor(diff / 7) + 1;
  return `${y}-W${String(w).padStart(2, '0')}`;
}

export function lastNDays(n) {
  const out = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    out.push(toISODate(d));
  }
  return out;
}

export function weekdayLabels() {
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
}

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function shortWeekday(iso) {
  return SHORT[parseISODate(iso).getDay()];
}
