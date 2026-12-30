// Arm kinematics for SYN-1. Lengths and limits come from the URDF, never from constants here.

const numbers = (text) => text.trim().split(/\s+/).map(Number)

/** Reads what the arm solver needs from a URDF document. */
export function armFromUrdf(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const joint = (name) => doc.querySelector(`joint[name="${name}"]`)
  const origin = (name) => numbers(joint(name).querySelector('origin').getAttribute('xyz'))
  const limit = (name) => ['lower', 'upper'].map((k) => Number(joint(name).querySelector('limit').getAttribute(k)))
  const yaw = origin('base_yaw')
  return {
    mountX: yaw[0],
    mountZ: yaw[2] + origin('shoulder')[2],
    lengths: [origin('elbow')[2], origin('wrist')[2], origin('tool_joint')[2]],
    limits: Object.fromEntries(['base_yaw', 'shoulder', 'elbow', 'wrist'].map((n) => [n, limit(n)])),
  }
}

/** Joint angles to tool tip. `reach` is measured from the robot's centre in the arm's plane. */
export function forward(arm, q) {
  let pitch = 0
  let reach = arm.mountX
  let height = arm.mountZ
  arm.lengths.forEach((length, i) => {
    pitch += [q.shoulder, q.elbow, q.wrist][i]
    reach += length * Math.sin(pitch)
    height += length * Math.cos(pitch)
  })
  return { reach, height, pitch }
}

/** Tool tip to joint angles, elbow up. Returns null when the point is out of reach or breaks a limit. */
export function inverse(arm, { reach, height, pitch }) {
  const [a, b, c] = arm.lengths
  const r = reach - arm.mountX - c * Math.sin(pitch)
  const h = height - arm.mountZ - c * Math.cos(pitch)
  const cos = (r * r + h * h - a * a - b * b) / (2 * a * b)
  if (cos < -1 || cos > 1) return null
  const elbow = Math.acos(cos)
  const shoulder = Math.atan2(r, h) - Math.atan2(b * Math.sin(elbow), a + b * Math.cos(elbow))
  const q = { shoulder, elbow, wrist: pitch - shoulder - elbow }
  const ok = Object.entries(q).every(([n, v]) => v >= arm.limits[n][0] && v <= arm.limits[n][1])
  return ok ? q : null
}

/** Like `inverse`, but tilts the tool until some solution exists. */
export function inverseAnyPitch(arm, { reach, height, pitch }) {
  for (let turn = 0; turn <= 1.6; turn += 0.08) {
    for (const p of [pitch + turn, pitch - turn]) {
      const q = inverse(arm, { reach, height, pitch: p })
      if (q) return q
    }
  }
  return null
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export const toDegrees = (rad) => (rad * 180) / Math.PI
export const toRadians = (deg) => (deg * Math.PI) / 180
