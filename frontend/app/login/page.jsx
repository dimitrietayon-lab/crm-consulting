'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import PonturoLogo from '@/components/layout/PonturoLogo'
import toast from 'react-hot-toast'
import { getToken } from '@/lib/auth'
import { api } from '@/lib/api'

function MicrosoftIcon() {
  return (
    <svg viewBox="0 0 21 21" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}

export default function LoginPage() {
  const router = useRouter()
  const [form, setForm] = useState({ email: '', password: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [entraEnabled, setEntraEnabled] = useState(false)

  useEffect(() => {
    // If already authenticated, redirect to dashboard
    if (getToken()) {
      router.push('/?tab=akquise')
      return
    }

    // Handle token / error from Entra ID callback (?token= or ?error=)
    const params = new URLSearchParams(window.location.search)
    const token = params.get('token')
    if (token) {
      handleEntraToken(token)
      return
    }

    const err = params.get('error')
    if (err) {
      setError(
        err === 'entra_denied'
          ? 'Microsoft-Login abgebrochen.'
          : 'Microsoft-Login fehlgeschlagen. Bitte versuchen Sie es erneut.'
      )
    }

    // Fetch runtime config (entraEnabled)
    api.get('/auth/config').then((cfg) => {
      if (cfg?.entraEnabled) setEntraEnabled(true)
    }).catch(() => {})
  }, [])

  async function handleEntraToken(token) {
    try {
      // Decode user from JWT payload (no verification needed, server already validated)
      const payload = JSON.parse(atob(token.split('.')[1]))
      localStorage.setItem('crm_token', token)
      localStorage.setItem('crm_user', JSON.stringify({
        id: payload.id,
        email: payload.email,
        name: payload.name,
        role: payload.role,
      }))
      toast.success('Erfolgreich angemeldet!')
      router.push('/?tab=akquise')
    } catch {
      setError('Anmeldung fehlgeschlagen. Bitte versuchen Sie es erneut.')
    }
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))
    if (error) setError('')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.email || !form.password) {
      setError('Bitte E-Mail und Passwort eingeben.')
      return
    }

    setLoading(true)
    setError('')

    try {
      const data = await api.post('/auth/login', {
        email: form.email,
        password: form.password,
      })

      if (!data) return // 401 handled by api.js

      // Save token and user
      localStorage.setItem('crm_token', data.token)
      localStorage.setItem('crm_user', JSON.stringify(data.user))

      toast.success('Erfolgreich angemeldet!')
      router.push('/?tab=akquise')
    } catch (err) {
      setError(err.message || 'Anmeldung fehlgeschlagen. Bitte überprüfen Sie Ihre Zugangsdaten.')
    } finally {
      setLoading(false)
    }
  }

  function handleEntraLogin() {
    // nginx proxies /api → backend:3004, so this works in both dev and prod
    const apiBase = process.env.NEXT_PUBLIC_API_URL || '/api'
    window.location.href = `${apiBase}/auth/entra/login`
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      {/* Background pattern */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-transparent to-transparent pointer-events-none" />

      <div className="relative w-full max-w-md">
        {/* Logo card */}
        <div className="text-center mb-8">
          <PonturoLogo className="w-16 h-16 mb-4" />
          <h1 className="text-2xl font-bold text-white">CRM Consulting</h1>
          <p className="mt-1 text-slate-400 text-sm">Für Banken &amp; Versicherungen</p>
        </div>

        {/* Login card */}
        <div className="bg-white rounded-2xl shadow-2xl shadow-black/20 p-8">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-gray-900">Anmelden</h2>
            <p className="mt-1 text-sm text-gray-500">Bitte melden Sie sich mit Ihren Zugangsdaten an.</p>
          </div>

          {/* Microsoft login button */}
          {entraEnabled && (
            <button
              type="button"
              onClick={handleEntraLogin}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 mb-5 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 transition-colors"
            >
              <MicrosoftIcon />
              Mit Microsoft anmelden
            </button>
          )}

          {entraEnabled && (
            <div className="relative mb-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-2 text-gray-400">oder mit E-Mail</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Error message */}
            {error && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg">
                <span className="text-red-600 text-sm">{error}</span>
              </div>
            )}

            {/* Email */}
            <div>
              <label htmlFor="email" className="label">
                E-Mail-Adresse
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={form.email}
                onChange={handleChange}
                placeholder="name@firma.de"
                className="input"
                disabled={loading}
              />
            </div>

            {/* Password */}
            <div>
              <label htmlFor="password" className="label">
                Passwort
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={form.password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  className="input pr-10"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full justify-center py-2.5 mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Anmelden...
                </>
              ) : (
                'Anmelden'
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <p className="text-center mt-6 text-slate-500 text-xs">
          &copy; {new Date().getFullYear()} CRM Consulting. Alle Rechte vorbehalten.
        </p>
      </div>
    </div>
  )
}
