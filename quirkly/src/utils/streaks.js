import { addDays, toISODate, weekKey } from './dates.js';

/**
 * @param {import('../types.js').Habit} habit
 * @param {string} todayIso
 */
export function habitStreak(habit, todayIso = toISODate()) {
  if (!habit.active) return 0;
  const dates = new Set(habit.completedDates || []);
  if (habit.frequency === 'weekly') {
    return weeklyStreak(habit, dates, todayIso);
  }
  return dailyStreak(dates, todayIso);
}

function dailyStreak(dates, todayIso) {
  let streak = 0;
  let cursor = todayIso;
  if (!dates.has(todayIso)) {
    cursor = addDays(todayIso, -1);
  }
  while (dates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/**
 * Weekly: count consecutive weeks where completions in that week >= targetDays.
 * Like today for a daily habit, the current week only counts once its target is met,
 * so the streak does not drop to 0 every Monday.
 * @param {import('../types.js').Habit} habit
 * @param {Set<string>} dates
 * @param {string} todayIso
 */
function weeklyStreak(habit, dates, todayIso) {
  const target = Math.max(1, habit.targetDays || 1);
  // Count completions per week once, instead of rescanning every date for every week
  const perWeek = new Map();
  for (const dt of dates) {
    const wk = weekKey(dt);
    perWeek.set(wk, (perWeek.get(wk) || 0) + 1);
  }
  const met = (iso) => (perWeek.get(weekKey(iso)) || 0) >= target;

  let streak = 0;
  let cursor = met(todayIso) ? todayIso : addDays(todayIso, -7);
  while (met(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }
  return streak;
}

/**
 * @param {import('../types.js').Habit[]} habits
 * @param {string} todayIso
 */
export function bestStreakAcrossHabits(habits, todayIso) {
  return habits.reduce((m, h) => Math.max(m, habitStreak(h, todayIso)), 0);
}
