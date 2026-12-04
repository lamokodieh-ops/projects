// The gallery demo's in-browser API should behave like the Flask API. Run with `npm test`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoApi } from './demoStore.js'

const holdingsFor = async (symbol) => (await demoApi.investments()).investments.filter((h) => h.symbol === symbol)
const cash = async () => (await demoApi.me()).user.cash_balance

// First, while the store is untouched by the other tests.
test('the 90-day history ends at the net worth the page shows', async () => {
  const { net_worth } = await demoApi.trends()
  const { summary } = await demoApi.dashboard()
  assert.equal(net_worth.length, 91)
  // It used to end about 20% above today's value, so the chart and the totals disagreed.
  assert.equal(net_worth.at(-1).total_value, summary.total_value)
  assert.equal(net_worth.at(-1).cash_balance, summary.cash_balance)
})

test('buying more of a held symbol joins that position at a blended cost', async () => {
  const [before] = await holdingsFor('AAPL')
  await demoApi.addInvestment({ symbol: 'aapl', shares: 2, avg_cost: 100, asset_class: 'Equity' })
  const after = await holdingsFor('AAPL')
  // The demo used to add a second AAPL row.
  assert.equal(after.length, 1)
  assert.equal(after[0].id, before.id)
  assert.equal(after[0].shares, before.shares + 2)
  const blended = (before.shares * before.avg_cost + 2 * 100) / (before.shares + 2)
  assert.equal(after[0].avg_cost, Math.round(blended * 100) / 100)
  // No price given, so it keeps the market price instead of dropping to the $100 paid.
  assert.equal(after[0].current_price, before.current_price)
})

test('a new symbol becomes its own holding', async () => {
  await demoApi.addInvestment({ symbol: 'vxus', shares: 3, avg_cost: 60 })
  const [added] = await holdingsFor('VXUS')
  assert.equal(added.shares, 3)
  assert.equal(added.current_price, 60)
})

test('a buy with no shares or no cost is refused, as the API does', async () => {
  for (const body of [
    { symbol: 'ZERO', shares: 0, avg_cost: 10 },
    { symbol: 'ZERO', shares: 1, avg_cost: 0 },
    { symbol: '', shares: 1, avg_cost: 10 },
  ]) {
    await assert.rejects(demoApi.addInvestment(body), /Symbol, shares, and avg_cost are required/)
  }
  assert.equal((await holdingsFor('ZERO')).length, 0)
})

test('deleting an expense gives the cash back, as the API does', async () => {
  const { transaction } = await demoApi.addTransaction({ kind: 'expense', amount: 48, category: 'Utilities' })
  const before = await cash()
  const result = await demoApi.deleteTransaction(transaction.id)
  assert.equal(result.cash_balance, Math.round((before + 48) * 100) / 100)
  assert.equal(await cash(), result.cash_balance)
})

test('deleting income takes the cash back out', async () => {
  const { transaction } = await demoApi.addTransaction({ kind: 'income', amount: 200, category: 'Side work' })
  const before = await cash()
  const result = await demoApi.deleteTransaction(transaction.id)
  assert.equal(result.cash_balance, Math.round((before - 200) * 100) / 100)
})
