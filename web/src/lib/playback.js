// Smooth playback of robot states. Frames arrive about 20 times a second; the scene draws
// 60 times a second, slightly in the past, so there is always a later frame to move towards.
const DELAY = 0.1
const KEEP = 12

const mix = (a, b, t) => a + (b - a) * t
export function mixAngle(a, b, t) {
  const d = ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI
  return a + d * t
}

export class Playback {
  frames = []

  push(frame, now) {
    this.frames.push({ at: now, frame })
    if (this.frames.length > KEEP) this.frames.shift()
  }

  clear() {
    this.frames = []
  }

  /** Interpolated state for time `now` (seconds), or null before the first frame. */
  sample(now) {
    const { frames } = this
    if (!frames.length) return null
    const at = now - DELAY
    let i = frames.length - 1
    while (i > 0 && frames[i].at > at) i--
    const a = frames[i]
    const b = frames[Math.min(i + 1, frames.length - 1)]
    const t = b.at > a.at ? Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at))) : 1
    return blend(a.frame, b.frame, t)
  }
}

function blend(a, b, t) {
  const joints = {}
  for (const key in b.joints) joints[key] = mix(a.joints[key], b.joints[key], t)
  // A reset teleports the robot. Sliding there would show a motion that never happened.
  const jump = Math.hypot(b.pose.x - a.pose.x, b.pose.y - a.pose.y) > 0.3
  const k = jump ? 1 : t
  return {
    ...b,
    joints,
    pose: { x: mix(a.pose.x, b.pose.x, k), y: mix(a.pose.y, b.pose.y, k), yaw: mixAngle(a.pose.yaw, b.pose.yaw, k) },
    cube: { ...b.cube, position: b.cube.position.map((v, i) => mix(a.cube.position[i], v, k)), yaw: mixAngle(a.cube.yaw, b.cube.yaw, k) },
  }
}
