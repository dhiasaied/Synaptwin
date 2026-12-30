import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAccount } from './lib/useAccount.js'
import { Landing } from './pages/Landing.jsx'
import { SignIn } from './pages/SignIn.jsx'

const Lab = lazy(() => import('./pages/Lab.jsx'))

function Private({ children }) {
  const user = useAccount((s) => s.user)
  if (user === undefined) return <p className="page-wait">Checking your account…</p>
  return user ? children : <Navigate to="/signin" replace />
}

export function App() {
  const check = useAccount((s) => s.check)
  useEffect(() => void check(), [check])
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="page-wait">Loading the lab…</p>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignIn create />} />
          <Route path="/lab" element={<Private><Lab /></Private>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
