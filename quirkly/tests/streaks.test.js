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

// Twice a week. Weeks run Monday to Sunday, and 7 Dec 2026 is a Monday.
const twiceWeekly = (completedDates) => ({ active: true, frequency: 'weekly', targetDays: 2, completedDates });
const lastThreeWeeksMet = ['2026-11-16', '2026-11-21', '2026-11-23', '2026-11-28', '2026-11-30', '2026-12-05'];

test('weekly streak keeps counting while the current week is in progress', () => {
  inZone('UTC', () => {
    // One session so far this week: the three full weeks before it still count
    assert.equal(habitStreak(twiceWeekly([...lastThreeWeeksMet, '2026-12-07']), '2026-12-07'), 3);
    assert.equal(habitStreak(twiceWeekly(lastThreeWeeksMet), '2026-12-07'), 3);
  });
});

test('weekly streak adds the current week once its target is met', () => {
  inZone('UTC', () => {
    assert.equal(habitStreak(twiceWeekly([...lastThreeWeeksMet, '2026-12-07', '2026-12-09']), '2026-12-09'), 4);
  });
});

test('a week below target ends the weekly streak', () => {
  inZone('UTC', () => {
    // The week of 23 Nov has one session only
    const dates = ['2026-11-16', '2026-11-21', '2026-11-23', '2026-11-30', '2026-12-05'];
    assert.equal(habitStreak(twiceWeekly(dates), '2026-12-07'), 1);
  });
});

test('inactive habits have no streak', () => {
  assert.equal(habitStreak({ ...daily(['2026-12-04']), active: false }, '2026-12-04'), 0);
});
