// Run with `npm test` (Node's built-in test runner, no extra packages).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatPct, formatUsd, netWorthAxis } from './format.js'

const labelsFor = (values) => {
  const axis = netWorthAxis(values)
  return axis.ticks.map(axis.format)
}

test('a live series that moves by a few hundred dollars gets distinct labels', () => {
  // The old formatter turned all of these into "$91k".
  const labels = labelsFor([91120.4, 91188.49, 91274.07, 91230.1])
  assert.equal(new Set(labels).size, labels.length)
  assert.deepEqual(labels, ['$91.10k', '$91.15k', '$91.20k', '$91.25k', '$91.30k'])
})

test('a series that moves by a few dollars uses whole dollars', () => {
  const labels = labelsFor([91272.1, 91274.07, 91279.9])
  assert.equal(new Set(labels).size, labels.length)
  assert.ok(labels.every((l) => /^\$91,2\d\d$/.test(l)), labels.join(' '))
})

test('a 90-day series keeps short labels in thousands', () => {
  assert.deepEqual(labelsFor([84210, 88000, 92880]), ['$84k', '$86k', '$88k', '$90k', '$92k', '$94k'])
})

test('ticks cover the data', () => {
  const values = [84210, 92880]
  const { domain } = netWorthAxis(values)
  assert.ok(domain[0] <= 84210 && domain[1] >= 92880)
})

test('a flat series gets a band around it with distinct labels', () => {
  const axis = netWorthAxis([91274.07, 91274.07, 91274.07])
  assert.ok(axis.domain[0] < 91274.07 && axis.domain[1] > 91274.07)
  const labels = axis.ticks.map(axis.format)
  assert.equal(new Set(labels).size, labels.length)
})

test('no data falls back to automatic ticks', () => {
  assert.equal(netWorthAxis([]).ticks, undefined)
})

test('currency and percent formats are unchanged', () => {
  assert.equal(formatUsd(1234.5), '$1,234.50')
  assert.equal(formatUsd(undefined), '$0.00')
  assert.equal(formatPct(2.5), '+2.50%')
  assert.equal(formatPct(-1), '-1.00%')
})
