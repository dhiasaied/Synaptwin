import { mixAngle, Playback } from '../src/lib/playback.js'

const frame = (x, yaw = 0) => ({
  pose: { x, y: 0, yaw }, joints: { wrist: x }, cube: { position: [x, 0, 0], yaw: 0, held: false }, powered: true,
})

test('draws between two frames, a little in the past', () => {
  const p = new Playback()
  p.push(frame(0), 1)
  p.push(frame(0.1), 1.05)
  expect(p.sample(1.125).pose.x).toBeCloseTo(0.05)
  expect(p.sample(1.125).joints.wrist).toBeCloseTo(0.05)
  expect(p.sample(9).pose.x).toBeCloseTo(0.1)
})

test('turns the short way across 180 degrees', () => {
  expect(Math.abs(mixAngle(3.1, -3.1, 0.5))).toBeCloseTo(Math.PI, 1)
})

test('a reset jumps instead of sliding', () => {
  const p = new Playback()
  p.push(frame(2), 1)
  p.push(frame(0), 1.05)
  expect(p.sample(1.125).pose.x).toBe(0)
})

test('has nothing to show before the first frame', () => {
  expect(new Playback().sample(1)).toBeNull()
})
