import { useEffect } from 'react'
import { useLab } from '../lib/useLab.js'
import { Icon } from './Icon.jsx'

const WORDS = {
  start: 'Start', stop: 'Stop', reset: 'Reset', drive: 'Drive', joints: 'Move joints', gripper: 'Gripper',
  exercise_start: 'Begin exercise', exercise_stop: 'Leave exercise',
}
const STATUS = { accepted: 'accepted', clamped: 'limited', rejected: 'refused' }

/** Start, Stop and Reset. Always on screen, at every size. */
export function PowerBar() {
  const send = useLab((s) => s.send)
  const online = useLab((s) => s.status === 'online')
  const powered = useLab((s) => !!s.state?.powered)
  const ready = useLab((s) => !!s.state)
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && send('stop')
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [send])
  return (
    <div className="power" role="group" aria-label="Robot power">
      <button type="button" className="power-start" disabled={!ready || powered} onClick={() => send('start')}><Icon name="start" size={20} /> {powered ? 'Running' : 'Start'}</button>
      <button type="button" className="power-stop" disabled={!online} onClick={() => send('stop')}><Icon name="stop" size={20} /> Stop</button>
      <button type="button" className="power-reset" disabled={!ready} onClick={() => send('reset')}><Icon name="reset" size={20} /> Reset</button>
    </div>
  )
}

/** The gateway's answer to the last command, in words. */
export function LastAnswer() {
  const last = useLab((s) => s.log[0])
  return (
    <p className="answer" data-status={last?.status}>
      {last ? (
        <>
          <strong>{WORDS[last.kind] ?? 'Command'} {STATUS[last.status]}</strong>
          {last.count > 1 && <span className="count">×{last.count}</span>} {last.detail}
        </>
      ) : 'The gateway answers every command here.'}
    </p>
  )
}

const ENDINGS = {
  ended: ['This session has ended', (r) => ({ idle: 'It was idle for too long.', 'time limit': 'It reached the time limit.' })[r] ?? 'The simulation was closed.'],
  replaced: ['The lab is open in another window', () => 'One learner has one robot. Continue there, or bring it back here.'],
  full: ['Every simulation place is taken', () => 'Try again in a few minutes.'],
  flooded: ['Too many commands', () => 'The gateway closed the connection to protect the robot.'],
  offline: ['The gateway cannot be reached', () => 'Check your connection, or that the gateway is running.'],
  'signed-out': ['You are signed out', () => 'Sign in again to continue.'],
}

export function Connection({ onSignIn }) {
  const { status, reason, open } = useLab()
  const ready = useLab((s) => !!s.state)
  const ending = ENDINGS[status]
  if (ending) {
    return (
      <div className="connection ended" role="alertdialog" aria-labelledby="ending" aria-describedby="ending-text">
        <h2 id="ending">{ending[0]}</h2>
        <p id="ending-text">{ending[1](reason)}</p>
        {status === 'signed-out'
          ? <button type="button" className="button" onClick={onSignIn}>Sign in</button>
          : <button type="button" className="button" autoFocus onClick={() => open()}>{status === 'ended' ? 'Start a new session' : 'Connect'}</button>}
      </div>
    )
  }
  if (status === 'online' && ready) return null
  return (
    <p className="connection" role="status">
      {status === 'online' ? 'Starting your simulator…' : status === 'reconnecting' ? 'Connection lost. Trying again…' : 'Connecting to the gateway…'}
    </p>
  )
}
