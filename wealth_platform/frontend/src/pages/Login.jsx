import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function Login() {
  const { user, notice, login, register } = useAuth()
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/" replace />

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'login') await login(email, password)
      else await register(name, email, password)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div className="brand-mark">
          Fort<span>is</span>
        </div>
        <p className="hero-line">
          Your investments, cash and spending on one screen, with prices that move with the market.
        </p>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="lede">
            Sign in to see your portfolio in real time.
          </p>
          {notice && <p className="notice">{notice}</p>}

          <div className="tabs" role="group" aria-label="Sign in or register">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              aria-pressed={mode === 'login'}
              onClick={() => setMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              aria-pressed={mode === 'register'}
              onClick={() => setMode('register')}
            >
              Register
            </button>
          </div>

          <form onSubmit={onSubmit}>
            {mode === 'register' && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoComplete="name"
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Working…' : mode === 'login' ? 'Enter Fortis' : 'Start tracking'}
            </button>
          </form>

          <div className="demo-hint">
            {import.meta.env.VITE_DEMO === 'true' ? 'Gallery demo, so any email and password work. Try ' : 'Demo account: '}
            <code>demo@fortis.app</code> / <code>Demo123!</code>
            {import.meta.env.VITE_DEMO === 'true' && mode === 'login' && (
              <div>
                <button
                  type="button"
                  className="demo-fill"
                  onClick={() => {
                    setEmail('demo@fortis.app')
                    setPassword('Demo123!')
                  }}
                >
                  Use the demo account
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  )
}