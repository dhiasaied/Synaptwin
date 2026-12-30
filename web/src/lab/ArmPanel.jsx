import { useCallback, useEffect, useRef, useState } from 'react'
import { armFromUrdf, clamp, forward, inverse, toDegrees, toRadians } from '../lib/kinematics.js'
import { useLab } from '../lib/useLab.js'
import { Icon } from './Icon.jsx'
import { useHold } from './useHold.js'

const JOINTS = [['base_yaw', 'Base'], ['shoulder', 'Shoulder'], ['elbow', 'Elbow'], ['wrist', 'Wrist']]
const SEND_MS = 100
const TIP_STEP = 0.01
const POSES = [
  ['Fold', { base_yaw: 0, shoulder: -0.45, elbow: 2.2, wrist: 0.9 }],
  ['Level', { reach: 0.4, height: 0.4, pitch: Math.PI / 2 }],
]

let armRequest
/** Arm lengths and limits from the same URDF the scene draws. */
function useArm() {
  const [arm, setArm] = useState(null)
  useEffect(() => {
    let live = true
    armRequest ??= fetch('/robot/synaptwin_description/urdf/syn1.urdf').then((r) => r.text()).then(armFromUrdf)
    armRequest.then((a) => live && setArm(a), () => (armRequest = undefined))
    return () => void (live = false)
  }, [])
  return arm
}

/** Sends the newest value at most once per SEND_MS, and always sends the last one. */
function useThrottledSend(type) {
  const send = useLab((s) => s.send)
  const box = useRef({ timer: 0, value: null })
  useEffect(() => () => clearTimeout(box.current.timer), [])
  return useCallback((value) => {
    const b = box.current
    b.value = value
    if (b.timer) return
    const flush = () => {
      if (!b.value) return void (b.timer = 0)
      send(type, b.value)
      b.value = null
      b.timer = setTimeout(flush, SEND_MS)
    }
    flush()
  }, [send, type])
}

function TipButton({ name, label, move, disabled }) {
  const timer = useRef()
  const start = useCallback(() => {
    move(name)
    timer.current = setInterval(() => move(name), SEND_MS)
  }, [move, name])
  const end = useCallback(() => clearInterval(timer.current), [])
  return (
    <button type="button" className={`pad-button pad-${name}`} aria-label={label} disabled={disabled} {...useHold(start, end)}>
      <Icon name={{ up: 'up', down: 'down', left: 'back', right: 'forth' }[name]} />
    </button>
  )
}

export function ArmPanel() {
  const joints = useLab((s) => s.state?.joints)
  const powered = useLab((s) => !!s.state?.powered)
  const send = useLab((s) => s.send)
  const arm = useArm()
  const [mode, setMode] = useState('joints')
  const [target, setTarget] = useState(null)
  const [note, setNote] = useState('')
  const sendJoints = useThrottledSend('joints')

  // With the motors off the arm holds its place, so the sliders follow the robot.
  useEffect(() => {
    if (!powered) setTarget(null)
  }, [powered])

  const goal = target ?? joints
  const go = (positions) => {
    setTarget({ ...goal, ...positions })
    setNote('')
    sendJoints({ positions })
  }

  // The tip pad keeps the tool's angle and lets inverse kinematics find the joints.
  const box = useRef()
  box.current = { goal, go, arm }
  const move = useCallback((name) => {
    const { goal: q, go: apply, arm: a } = box.current
    if (!a || !q) return
    const tip = forward(a, q)
    if (name === 'up' || name === 'down') tip.height += name === 'up' ? TIP_STEP : -TIP_STEP
    else tip.reach += name === 'right' ? TIP_STEP : -TIP_STEP
    const solution = inverse(a, tip)
    if (solution) apply(solution)
    else setNote('The arm cannot reach further that way at this tool angle.')
  }, [])
  const tilt = (degrees) => {
    const solution = inverse(arm, { ...forward(arm, goal), pitch: toRadians(degrees) })
    if (solution) go(solution)
    else setNote('No joint solution for that angle here.')
  }

  const ready = powered && !!joints && !!arm
  const tip = arm && goal ? forward(arm, goal) : null
  return (
    <section className="panel arm" aria-labelledby="arm-title">
      <div className="panel-head">
        <h2 id="arm-title">Arm</h2>
        <div className="switch" role="group" aria-label="Arm control">
          <button type="button" aria-pressed={mode === 'joints'} onClick={() => setMode('joints')}>Joints</button>
          <button type="button" aria-pressed={mode === 'tip'} onClick={() => setMode('tip')}>Tip</button>
        </div>
      </div>

      {mode === 'joints' ? (
        <div className="joint-sliders">
          {JOINTS.map(([name, label]) => {
            const [lo, hi] = (arm?.limits[name] ?? [-1, 1]).map(toDegrees)
            const now = joints ? toDegrees(joints[name]) : 0
            const want = goal ? toDegrees(goal[name]) : 0
            return (
              <label className="slider" key={name}>
                <span>{label} <span className="value">{now.toFixed(0)}°</span></span>
                <span className="slider-track" style={{ '--now': clamp((now - lo) / (hi - lo), 0, 1) }}>
                  <input
                    type="range" min={Math.ceil(lo)} max={Math.floor(hi)} step="1" value={Math.round(want)} disabled={!ready}
                    aria-valuetext={`target ${Math.round(want)} degrees`}
                    onChange={(e) => go({ [name]: clamp(toRadians(Number(e.target.value)), ...arm.limits[name]) })}
                  />
                </span>
              </label>
            )
          })}
        </div>
      ) : (
        <div className="tip">
          <div className="pad small">
            <TipButton name="up" label="Tip up" move={move} disabled={!ready} />
            <TipButton name="left" label="Tip closer" move={move} disabled={!ready} />
            <TipButton name="right" label="Tip further" move={move} disabled={!ready} />
            <TipButton name="down" label="Tip down" move={move} disabled={!ready} />
          </div>
          <dl className="facts">
            <div><dt>Reach</dt><dd>{tip ? tip.reach.toFixed(2) : '–'} m</dd></div>
            <div><dt>Height</dt><dd>{tip ? tip.height.toFixed(2) : '–'} m</dd></div>
          </dl>
          <label className="slider">
            <span>Tool angle <span className="value">{tip ? toDegrees(tip.pitch).toFixed(0) : '–'}°</span></span>
            <input type="range" min="45" max="180" step="1" disabled={!ready} value={tip ? Math.round(toDegrees(tip.pitch)) : 90} onChange={(e) => tilt(Number(e.target.value))} />
          </label>
        </div>
      )}
      <p className="note" role="status">{note}</p>

      <div className="arm-actions">
        <span className="arm-label">Poses</span>
        {POSES.map(([label, pose]) => (
          <button key={label} type="button" className="chip" disabled={!ready} onClick={() => go('reach' in pose ? { base_yaw: 0, ...inverse(arm, pose) } : pose)}>{label}</button>
        ))}
      </div>
      <div className="arm-actions">
        <span className="arm-label">Gripper</span>
        <button type="button" className="chip" disabled={!powered} onClick={() => send('gripper', { opening: 0.035 })}>Open</button>
        <button type="button" className="chip" disabled={!powered} onClick={() => send('gripper', { opening: 0 })}>Close</button>
      </div>
    </section>
  )
}
