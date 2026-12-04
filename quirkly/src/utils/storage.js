import { BRAND, normalizeTheme } from '../brand.js';

const STORAGE_KEY = BRAND.storageKey;
const LEGACY_KEY = BRAND.legacyStorageKey;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Saved data and imported files can be old, hand-edited or from another app.
// These helpers keep only values of the type each screen expects, so a bad field
// is dropped instead of crashing the app.
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const textList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function cleanProfile(p) {
  if (!isRecord(p) || typeof p.name !== 'string' || typeof p.email !== 'string') return null;
  const quiz = isRecord(p.quizAnswers) ? p.quizAnswers : null;
  return {
    ...p,
    onboardingCompleted: p.onboardingCompleted === true,
    quizAnswers: quiz && { ...quiz, energyPeak: text(quiz.energyPeak) },
    derivedProfileType: text(p.derivedProfileType),
    derivedProfileBlurb: text(p.derivedProfileBlurb),
    derivedChallenges: textList(p.derivedChallenges),
    derivedStrengths: textList(p.derivedStrengths),
    memberSince: text(p.memberSince),
  };
}

function cleanHabit(h) {
  if (!isRecord(h) || typeof h.id !== 'string' || !h.id || typeof h.title !== 'string') return null;
  return {
    ...h,
    description: text(h.description),
    frequency: h.frequency === 'weekly' ? 'weekly' : 'daily',
    targetDays: finite(h.targetDays) ?? 1,
    category: text(h.category),
    preferredTime: text(h.preferredTime, 'morning'),
    createdAt: text(h.createdAt),
    completedDates: textList(h.completedDates).filter((d) => ISO_DATE.test(d)),
    active: Boolean(h.active),
    suggestedMicroStep: text(h.suggestedMicroStep),
    subtasks: textList(h.subtasks),
    progressTarget: finite(h.progressTarget),
    progressCurrent: finite(h.progressCurrent),
    snoozeUntil: ISO_DATE.test(h.snoozeUntil) ? h.snoozeUntil : undefined,
  };
}

/**
 * Normalize saved or imported state. Returns null when it is not an object at all.
 * @returns {import('../types.js').AppState | null}
 */
export function sanitizeState(raw) {
  if (!isRecord(raw)) return null;
  const seen = new Set();
  const habits = (Array.isArray(raw.habits) ? raw.habits : [])
    .map(cleanHabit)
    .filter((h) => h && !seen.has(h.id) && seen.add(h.id));
  return {
    profile: cleanProfile(raw.profile),
    habits,
    theme: normalizeTheme(raw.theme),
    morningNudges: raw.morningNudges !== false,
    weeklyReports: raw.weeklyReports !== false,
  };
}

/** @returns {import('../types.js').AppState | null} */
export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeState(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (!legacy) return null;
    const migrated = sanitizeState(JSON.parse(legacy));
    if (migrated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      localStorage.removeItem(LEGACY_KEY);
    }
    return migrated;
  } catch (err) {
    // Unreadable JSON or storage the browser blocks: start fresh rather than crash
    console.warn('Quirkly could not read saved data, so it starts fresh.', err);
    return null;
  }
}

/**
 * Save without throwing: a browser can block storage or run out of room, and the
 * app should keep working in memory instead of going blank.
 * @param {import('../types.js').AppState} state
 * @returns {boolean} whether the save worked
 */
export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.warn('Quirkly could not save. Changes last until this tab is closed.', err);
    return false;
  }
}

export function clearState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch (err) {
    console.warn('Quirkly could not clear saved data.', err);
  }
}

/** True when this browser lets Quirkly save. Site settings can block storage. */
export function canSaveData() {
  try {
    const probe = `${STORAGE_KEY}_probe`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function exportStateJson(state) {
  return JSON.stringify(sanitizeState(state) || state, null, 2);
}

/**
 * Read an exported file. Throws when the file is not a Quirkly export,
 * so a wrong file never replaces the data that is already saved.
 * @returns {import('../types.js').AppState}
 */
export function parseImportedState(json) {
  const raw = JSON.parse(json);
  const state = sanitizeState(raw);
  if (!state?.profile || !Array.isArray(raw.habits)) {
    throw new Error('This file is not a Quirkly export.');
  }
  return state;
}
