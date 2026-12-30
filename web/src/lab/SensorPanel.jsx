import { useEffect, useRef } from 'react'
import { toDegrees } from '../lib/kinematics.js'
import { COLORS } from '../lib/palette.js'
import { useLab } from '../lib/useLab.js'

const RANGE = 3 // metres shown on the scope
const HISTORY = 100 // ten seconds

/** Median of the five rays straight ahead: the same rule the exercises use. */
export function frontRange(ranges) {
  const m = Math.floor(ranges.length / 2)
  return ranges.slice(m - 2, m + 3).sort((a, b) => a - b)[2]
}

function useCanvas(draw, value) {
  const ref = useRef()
  useEffect(() => {
    const canvas = ref.current
    const g = canvas.getContext?.('2d')
    if (!g || !value) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const { clientWidth: w, clientHeight: h } = canvas
    if (canvas.width !== Math.round(w * ratio)) Object.assign(canvas, { width: Math.round(w * ratio), height: Math.round(h * ratio) })
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, w, h)
    draw(g, w, h, value)
  }, [draw, value])
  return ref
}

function drawScope(g, w, h, { ranges, start, step }) {
  const cx = w / 2
  const cy = h * 0.62
  const scale = (Math.min(w, h) * 0.6) / RANGE
  g.strokeStyle = '#b9c9c8'
  g.lineWidth = 1
  for (let r = 1; r <= RANGE; r++) {
    g.beginPath()
    g.arc(cx, cy, r * scale, 0, Math.PI * 2)
    g.stroke()
  }
  const at = ranges.map((r, i) => {
    const a = start + i * step + Math.PI / 2 // the robot faces up on the scope
    const d = Math.min(r, RANGE * 1.25) * scale
    return [cx + d * Math.cos(a), cy - d * Math.sin(a)]
  })
  g.beginPath()
  g.moveTo(cx, cy)
  at.forEach(([x, y]) => g.lineTo(x, y))
  g.closePath()
  g.fillStyle = 'rgba(36, 64, 230, 0.1)'
  g.fill()
  at.forEach(([x, y], i) => {
    if (ranges[i] > RANGE * 1.25) return
    g.fillStyle = ranges[i] < 0.45 ? COLORS.alert : COLORS.twin
    g.fillRect(x - 1.25, y - 1.25, 2.5, 2.5)
  })
  g.fillStyle = COLORS.pine
  g.beginPath()
  g.moveTo(cx, cy - 7)
  g.lineTo(cx + 5, cy + 6)
  g.lineTo(cx - 5, cy + 6)
  g.fill()
}

function drawTrace(g, w, h, { points }) {
  g.strokeStyle = '#b9c9c8'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(0, h / 2)
  g.lineTo(w, h / 2)
  g.stroke()
  g.strokeStyle = COLORS.twin
  g.lineWidth = 2
  g.lineJoin = 'round'
  g.beginPath()
  points.forEach((v, i) => g.lineTo(w - (points.length - 1 - i) * (w / HISTORY), h / 2 - (v / 0.6) * (h / 2 - 3)))
  g.stroke()
}

function Fact({ label, children, alert }) {
  return <div data-alert={alert || undefined}><dt>{label}</dt><dd>{children}</dd></div>
}

export function SensorPanel() {
  const state = useLab((s) => s.state)
  const label = useLab((s) => s.hello?.label)
  const history = useRef([])
  if (state && history.current.at(-1)?.t !== state.t) {
    history.current = [...history.current, { t: state.t, v: state.velocity.linear }].slice(-HISTORY)
  }
  const scope = useCanvas(drawScope, state?.lidar)
  const trace = useCanvas(drawTrace, state && { points: history.current.map((p) => p.v), t: state.t })
  const front = state ? frontRange(state.lidar.ranges) : null
  const f = (v, digits = 2) => (state ? (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits) : '–')

  return (
    <section className="panel sensors" aria-labelledby="sensors-title">
      <div className="panel-head">
        <h2 id="sensors-title">Sensors</h2>
        <p className="source">{label ?? 'Waiting for data'}</p>
      </div>
      <div className="sensor-grid">
        <figure>
          <canvas ref={scope} role="img" aria-label={front === null ? 'Lidar scope' : `Lidar scope. ${front.toFixed(2)} metres free ahead.`} />
          <figcaption>Lidar, 1 m rings</figcaption>
        </figure>
        <dl className="facts">
          <Fact label="Front" alert={front !== null && front < 0.45}>{f(front)} m</Fact>
          <Fact label="Heading">{f(toDegrees(state?.pose.yaw ?? 0), 0)}°</Fact>
          <Fact label="x">{f(state?.pose.x)} m</Fact>
          <Fact label="y">{f(state?.pose.y)} m</Fact>
          <Fact label="IMU turn">{f(state?.imu.gyro_z)} rad/s</Fact>
          <Fact label="Tool height">{f(state?.tool[2])} m</Fact>
          <Fact label="Gripper">{state ? (state.cube.held ? 'Holding' : `${(state.joints.gripper * 2000).toFixed(0)} mm`) : '–'}</Fact>
          <Fact label="Contact" alert={state?.contact}>{state ? (state.contact ? 'Touching' : 'None') : '–'}</Fact>
        </dl>
        <figure>
          <canvas ref={trace} role="img" aria-label={`Speed over the last ten seconds, now ${f(state?.velocity.linear)} metres per second`} />
          <figcaption>Speed, 10 s <output>{f(state?.velocity.linear)} m/s</output></figcaption>
        </figure>
      </div>
    </section>
  )
}
