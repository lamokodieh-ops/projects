import { useEffect, useState } from 'react'
import { api, formatUsd } from '../api'
import { useAuth } from '../AuthContext'

const EMPTY = {
  kind: 'expense',
  amount: '',
  category: 'General',
  description: '',
}

export default function Transactions() {
  const { user, setUser } = useAuth()
  const [items, setItems] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    const data = await api.transactions()
    setItems(data.transactions)
  }

  useEffect(() => {
    load().catch((err) => setError(err.message))
  }, [])

  async function onAdd(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await api.addTransaction({
        ...form,
        amount: Number(form.amount),
      })
      setForm(EMPTY)
      setUser({ ...user, cash_balance: data.cash_balance })
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function onDelete(id) {
    if (!confirm('Delete this transaction record?')) return
    setError('')
    try {
      const data = await api.deleteTransaction(id)
      // Deleting income or an expense changes cash, and the API sends the new balance.
      setUser((u) => (u ? { ...u, cash_balance: data.cash_balance } : u))
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Transactions</h1>
          <p>Record income and expenses to understand cash-flow trends.</p>
        </div>
      </header>

      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <h2>New transaction</h2>
        <form className="form-row" onSubmit={onAdd}>
          <div className="field">
            <label htmlFor="tx-type">Type</label>
            <select id="tx-type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="transfer">Transfer</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="tx-amount">Amount</label>
            <input id="tx-amount"
              type="number"
              step="0.01"
              min="0"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="tx-category">Category</label>
            <input id="tx-category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="tx-description">Description</label>
            <input id="tx-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Optional note"
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: 'auto' }}>
            {busy ? 'Saving…' : 'Add'}
          </button>
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="panel">
        <h2>History</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Transactions table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Category</th>
                <th>Description</th>
                <th>Amount</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id}>
                  <td>{new Date(t.occurred_at).toLocaleDateString()}</td>
                  <td style={{ textTransform: 'capitalize' }}>{t.kind}</td>
                  <td>{t.category}</td>
                  <td>{t.description || '—'}</td>
                  <td className="mono">{formatUsd(t.amount)}</td>
                  <td>
                    <button type="button" className="btn btn-danger" onClick={() => onDelete(t.id)}>
                      Delete
                      <span className="sr-only">
                        {' '}
                        {t.description || t.category}, {new Date(t.occurred_at).toLocaleDateString()}
                      </span>
                    </button>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--muted)' }}>
                    No transactions yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}