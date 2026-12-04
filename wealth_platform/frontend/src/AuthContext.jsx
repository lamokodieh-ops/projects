import { createContext, useContext, useEffect, useState } from 'react'
import { api, clearToken, getToken, setSessionEndHandler, setToken } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  // Why the user was signed out, shown on the sign-in page.
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setSessionEndHandler((message) => {
      setUser(null)
      setNotice(message)
    })
    return () => setSessionEndHandler(null)
  }, [])

  useEffect(() => {
    const token = getToken()
    if (!token) {
      setLoading(false)
      return
    }
    api
      .me()
      .then((data) => setUser(data.user))
      .catch(() => clearToken())
      .finally(() => setLoading(false))
  }, [])

  async function login(email, password) {
    // A stale token must not ride along, or a wrong password would look like a lost session.
    clearToken()
    const data = await api.login({ email, password })
    setToken(data.access_token)
    setNotice('')
    setUser(data.user)
    return data.user
  }

  async function register(name, email, password) {
    clearToken()
    const data = await api.register({ name, email, password })
    setToken(data.access_token)
    setNotice('')
    setUser(data.user)
    return data.user
  }

  function logout() {
    clearToken()
    setNotice('')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, setUser, loading, notice, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}