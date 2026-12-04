import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  canSaveData,
  clearState,
  exportStateJson,
  loadState,
  parseImportedState,
  saveState,
} from '../src/utils/storage.js';

// A small in-memory localStorage, since Node has none by default
const store = new Map();
const memoryStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
// What a browser does when site data is blocked: every call throws
const blockedStorage = {
  getItem: () => {
    throw new Error('SecurityError: access is denied');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError: access is denied');
  },
};
const useStorage = (s) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: s });
beforeEach(() => {
  store.clear();
  useStorage(memoryStorage);
});

const KEY = 'quirkly_state_v1';
const profile = { name: 'Sam Rivera', email: 'sam@example.test', onboardingCompleted: true };
const habit = { id: 'h1', title: 'Read 10 pages', frequency: 'daily', active: true, completedDates: ['2026-12-03'] };
const save = (state) => store.set(KEY, JSON.stringify(state));

test('saved habits with the wrong shape are dropped or cleaned, not crashed on', () => {
  save({
    profile,
    habits: [null, 7, { id: 'h2' }, { ...habit, id: 'h3', completedDates: 5, subtasks: 'x' }, habit, { ...habit, title: 'Same id' }],
  });
  const { habits } = loadState();
  assert.deepEqual(
    habits.map((h) => h.id),
    ['h3', 'h1'],
  );
  assert.deepEqual(habits[0].completedDates, []);
  assert.deepEqual(habits[0].subtasks, []);
  assert.equal(habits[1].title, 'Read 10 pages');
});

test('habits that are not a list load as an empty list', () => {
  save({ profile, habits: { a: 1 } });
  assert.deepEqual(loadState().habits, []);
});

test('saved data that is not an object is ignored', () => {
  for (const raw of ['[]', '"hi"', 'null', '42', '{oops']) {
    store.set(KEY, raw);
    assert.equal(loadState(), null, raw);
  }
});

test('profile fields the screens render are always text', () => {
  save({ profile: { ...profile, derivedChallenges: 'busy', quizAnswers: { energyPeak: 5 } }, habits: [] });
  const loaded = loadState().profile;
  assert.deepEqual(loaded.derivedChallenges, []);
  assert.equal(loaded.quizAnswers.energyPeak, '');

  save({ profile: { ...profile, name: { first: 'Sam' } }, habits: [] });
  assert.equal(loadState().profile, null);
});

test('old AtomicFlo data still moves to the Quirkly key', () => {
  store.set('atomicflo_state_v1', JSON.stringify({ profile, habits: [habit], theme: 'deep' }));
  const loaded = loadState();
  assert.equal(loaded.theme, 'ink');
  assert.equal(loaded.habits.length, 1);
  assert.ok(store.has(KEY));
  assert.ok(!store.has('atomicflo_state_v1'));
});

test('import accepts a Quirkly export', () => {
  const state = { profile, habits: [habit], theme: 'cloud', morningNudges: false, weeklyReports: true };
  const imported = parseImportedState(exportStateJson(state));
  assert.equal(imported.profile.name, 'Sam Rivera');
  assert.equal(imported.theme, 'cloud');
  assert.equal(imported.morningNudges, false);
  assert.deepEqual(imported.habits[0].completedDates, ['2026-12-03']);
});

test('import rejects files that are not Quirkly exports', () => {
  for (const text of ['{}', '[]', 'null', '{"profile":null,"habits":[]}', JSON.stringify({ profile }), 'not json']) {
    assert.throws(() => parseImportedState(text), undefined, text);
  }
});

test('blocked or full storage does not throw', (t) => {
  t.mock.method(console, 'warn', () => {});
  useStorage(blockedStorage);
  assert.equal(saveState({ profile, habits: [] }), false);
  assert.doesNotThrow(() => clearState());
  assert.equal(loadState(), null);
  assert.equal(canSaveData(), false);
  useStorage(memoryStorage);
  assert.equal(saveState({ profile, habits: [] }), true);
  assert.equal(canSaveData(), true);
});
