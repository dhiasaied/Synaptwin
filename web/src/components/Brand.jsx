import { Link } from 'react-router-dom'

export function Mark({ size = 28 }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M10 11c0 6 4 4 5 5M22 21c0-6-4-4-5-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="10" cy="9.5" r="4.4" fill="var(--impulse)" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="22" cy="22.5" r="4" fill="none" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  )
}

export function Brand() {
  return (
    <Link className="brand" to="/">
      <Mark /> Synaptwin
    </Link>
  )
}
