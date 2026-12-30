import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import '../styles/signin.css'
import { Brand } from '../components/Brand.jsx'
import { api } from '../lib/api.js'
import { useAccount } from '../lib/useAccount.js'

/** Decorative nerve between two cells: the learner's (filled) and the twin's (outlined). */
function Nerve() {
  return (
    <svg className="nerve" viewBox="0 0 400 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path className="nerve-line" d="M110 120c10 150 180 90 170 210s-60 60-50 130" />
      <path className="nerve-beads" d="M110 120c10 150 180 90 170 210s-60 60-50 130" pathLength="100" />
      <path className="nerve-pulse" d="M110 120c10 150 180 90 170 210s-60 60-50 130" pathLength="100" />
      <path className="nerve-dendrites" d="M110 120 50 60M110 120 40 140M110 120 130 40M110 120 180 80M110 120 70 200" />
      <circle className="cell" cx="110" cy="120" r="34" />
      <circle className="twin" cx="230" cy="478" r="26" />
    </svg>
  )
}

export function SignIn({ create = false }) {
  const { user, check, problem } = useAccount()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to="/lab" replace />

  const submit = async (event) => {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      await (create ? api.signUp(form) : api.signIn(form))
      await check()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <div className="signin">
      <aside><Nerve /></aside>
      <main>
        <Brand />
        <form onSubmit={submit} key={create ? 'up' : 'in'}>
          <h1>{create ? 'Create your account' : 'Welcome back'}</h1>
          {create && (
            <label>
              Name
              <input name="name" autoComplete="name" required maxLength={60} />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required maxLength={200} />
          </label>
          <label>
            Password
            <input
              name="password" type="password" required maxLength={128} minLength={create ? 10 : undefined}
              autoComplete={create ? 'new-password' : 'current-password'} aria-describedby={create ? 'rule' : undefined}
            />
          </label>
          {create && <p className="fine" id="rule">At least 10 characters.</p>}
          <p className="form-error" role="alert">{error || problem}</p>
          <button className="button big" disabled={busy}>{busy ? 'One moment…' : create ? 'Create account' : 'Sign in'}</button>
        </form>
        <p>
          {create ? 'Already have an account?' : 'New here?'}{' '}
          <Link className="text-link" to={create ? '/signin' : '/signup'} onClick={() => setError('')}>{create ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </main>
    </div>
  )
}
