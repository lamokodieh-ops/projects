import { test } from 'node:test'
import assert from 'node:assert/strict'
import { todayForDateInput } from './dates.js'

// Runs fn with Node's clock set to the given time zone, then puts it back
function inTimeZone(zone, fn) {
  const before = process.env.TZ
  process.env.TZ = zone
  try {
    return fn()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}

test('9 PM in Los Angeles is still the same day there', () => {
  // UTC has already moved on to 4 December
  const now = new Date('2026-12-04T05:00:00Z')
  assert.equal(inTimeZone('America/Los_Angeles', () => todayForDateInput(now)), '2026-12-03')
})

test('5 AM in Tokyo is already the next day there', () => {
  // UTC is still on 3 December
  const now = new Date('2026-12-03T20:00:00Z')
  assert.equal(inTimeZone('Asia/Tokyo', () => todayForDateInput(now)), '2026-12-04')
})

test('months and days have two digits, as date inputs expect', () => {
  const now = new Date('2026-01-05T12:00:00Z')
  assert.equal(inTimeZone('UTC', () => todayForDateInput(now)), '2026-01-05')
})
