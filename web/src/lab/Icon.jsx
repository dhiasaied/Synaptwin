const PATHS = {
  up: 'M12 5v14M6 11l6-6 6 6',
  down: 'M12 19V5M6 13l6 6 6-6',
  left: 'M9 6 4.5 10.5 9 15M5 10.5h8.5a5.5 5.5 0 0 1 0 11H11',
  right: 'M15 6l4.5 4.5L15 15M19 10.5h-8.5a5.5 5.5 0 0 0 0 11H13',
  back: 'M19 12H5M11 6l-6 6 6 6',
  forth: 'M5 12h14M13 6l6 6-6 6',
  start: 'M8 5.5v13l10-6.5z',
  stop: 'M7 7h10v10H7z',
  reset: 'M5 12a7 7 0 1 0 2.2-5.1M5 4.5V9h4.5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
}
export function Icon({ name, size = 22 }) {
  const solid = name === 'start' || name === 'stop'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  )
}
