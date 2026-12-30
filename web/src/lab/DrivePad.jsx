import { useCallback, useEffect, useRef, useState } from 'react'
import { useLab } from '../lib/useLab.js'
import { Icon } from './Icon.jsx'
import { useHold } from './useHold.js'

const REPEAT_MS = 100 // must stay well below the gateway's dead man's switch
const KEYS = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' }
const typing = (el) => el?.closest?.('input, select, textarea, [contenteditable]')

/** Turns the set of held directions into a velocity command. */
export function velocity(held, speed, limits) {
  const linear = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0)
  const turn = (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0)
  return { linear: linear * speed, angular: turn * Math.min(limits.angular, 0.25 + (speed / limits.linear) * 1.0) }
}

function PadButton({ name, label, active, press, release, disabled }) {
  const start = useCallback(() => press(name), [press, name])
  const end = useCallback(() => release(name), [release, name])
  return (
    <button type="button" className={`pad-button pad-${name}`} aria-label={label} data-active={active} disabled={disabled} {...useHold(start, end)}>
      <Icon name={name} size={26} />
    </button>
  )
}

export function DrivePad() {
  const send = useLab((s) => s.send)
  const limits = useLab((s) => s.hello?.limits)
  const powered = useLab((s) => !!s.state?.powered)
  const [speed, setSpeed] = useState(0.3)
  const [active, setActive] = useState([])
  const held = useRef(new Set())
  const latest = useRef()
  latest.current = { speed, limits }

  const update = useCallback(() => {
    setActive([...held.current])
    const { speed: v, limits: l } = latest.current
    if (l) send('drive', velocity(held.current, v, l))
  }, [send])
  const press = useCallback((name) => (held.current.add(name), update()), [update])
  const release = useCallback((name) => held.current.delete(name) && update(), [update])

  useEffect(() => {
    const timer = setInterval(() => held.current.size && update(), REPEAT_MS)
    return () => clearInterval(timer)
  }, [update])

  useEffect(() => {
    const down = (e) => {
      const name = KEYS[e.key.toLowerCase()]
      if (!name || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      e.preventDefault()
      if (!e.repeat) press(name)
    }
    const up = (e) => release(KEYS[e.key.toLowerCase()])
    const drop = () => {
      if (!held.current.size) return
      held.current.clear()
      update()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', drop)
    }
  }, [press, release, update])

  const button = (name, label) => (
    <PadButton name={name} label={label} active={active.includes(name)} press={press} release={release} disabled={!powered} />
  )
  return (
    <section className="panel drive" aria-labelledby="drive-title">
      <h2 id="drive-title">Drive</h2>
      <div className="pad">
        {button('up', 'Drive forward')}
        {button('left', 'Turn left')}
        {button('right', 'Turn right')}
        {button('down', 'Drive backward')}
      </div>
      <label className="slider">
        <span>Speed <span className="value">{speed.toFixed(2)} m/s</span></span>
        <input type="range" min="0.05" max={limits?.linear ?? 0.6} step="0.05" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
      </label>
      <p className="fine keys-hint">Keyboard: W A S D or arrows, Esc to stop.</p>
    </section>
  )
}
