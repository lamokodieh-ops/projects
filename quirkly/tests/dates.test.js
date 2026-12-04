import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, toISODate, weekKey } from '../src/utils/dates.js';
import { inZone } from './zone.js';

test('today is the local calendar day, even late in the evening', () => {
  inZone('America/New_York', () => {
    // 9:30 pm in New York is already the next day in UTC
    assert.equal(toISODate(new Date(2026, 11, 3, 21, 30)), '2026-12-03');
  });
  inZone('Asia/Kolkata', () => {
    // 1 am in India is still the previous day in UTC
    assert.equal(toISODate(new Date(2026, 11, 4, 1, 0)), '2026-12-04');
  });
});

test('addDays moves by whole days in every time zone', () => {
  for (const tz of ['UTC', 'America/New_York', 'Europe/Paris', 'Asia/Kolkata', 'Pacific/Auckland']) {
    inZone(tz, () => {
      assert.equal(addDays('2026-12-04', 1), '2026-12-05', tz);
      assert.equal(addDays('2026-12-04', -1), '2026-12-03', tz);
      assert.equal(addDays('2026-03-01', -1), '2026-02-28', tz);
      assert.equal(addDays('2026-12-31', 1), '2027-01-01', tz);
    });
  }
});

test('weekKey keeps the weeks on each side of a clock change apart', () => {
  inZone('America/New_York', () => {
    // Clocks went forward on 10 March 2024
    assert.notEqual(weekKey('2024-03-04'), weekKey('2024-03-11'));
    assert.equal(weekKey('2024-03-11'), weekKey('2024-03-17'));
  });
  inZone('Europe/Paris', () => {
    // Clocks go forward on 25 March 2029
    assert.notEqual(weekKey('2029-03-19'), weekKey('2029-03-26'));
  });
});
