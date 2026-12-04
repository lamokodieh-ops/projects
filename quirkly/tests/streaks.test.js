import assert from 'node:assert/strict';
import { test } from 'node:test';
import { habitStreak } from '../src/utils/streaks.js';
import { inZone } from './zone.js';

const daily = (completedDates) => ({ active: true, frequency: 'daily', targetDays: 1, completedDates });

test('daily streak counts back from today', () => {
  inZone('UTC', () => {
    assert.equal(habitStreak(daily(['2026-12-02', '2026-12-03', '2026-12-04']), '2026-12-04'), 3);
  });
});

test('daily streak still counts when today is not done yet', () => {
  inZone('UTC', () => {
    assert.equal(habitStreak(daily(['2026-12-01', '2026-12-02', '2026-12-03']), '2026-12-04'), 3);
  });
});

test('a missed day ends the daily streak', () => {
  inZone('UTC', () => {
    assert.equal(habitStreak(daily(['2026-12-01', '2026-12-03', '2026-12-04']), '2026-12-04'), 2);
  });
});

test('daily streak is the same east of UTC', () => {
  // 19 Nov to 4 Dec 2026, built with UTC math so the test does not lean on the code it checks
  const sixteenDays = Array.from({ length: 16 }, (_, i) => new Date(Date.UTC(2026, 11, 4 - i)).toISOString().slice(0, 10));
  for (const tz of ['Europe/Paris', 'Asia/Kolkata']) {
    inZone(tz, () => {
      assert.equal(habitStreak(daily(sixteenDays), '2026-12-04'), 16, tz);
    });
  }
});

test('inactive habits have no streak', () => {
  assert.equal(habitStreak({ ...daily(['2026-12-04']), active: false }, '2026-12-04'), 0);
});
