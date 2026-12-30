import { readFileSync } from 'node:fs'
import { armFromUrdf, forward, inverse, inverseAnyPitch } from '../src/lib/kinematics.js'

const arm = armFromUrdf(readFileSync('../ros2_ws/src/synaptwin_description/urdf/syn1.urdf', 'utf8'))

test('reads lengths and limits from the URDF', () => {
  expect(arm.lengths).toEqual([0.28, 0.24, 0.12])
  expect(arm.mountZ).toBeCloseTo(0.3)
  expect(arm.limits.elbow).toEqual([0, 2.6])
})

test('forward kinematics of an arm pointing straight up', () => {
  const tip = forward(arm, { shoulder: 0, elbow: 0, wrist: 0 })
  expect(tip.reach).toBeCloseTo(arm.mountX)
  expect(tip.height).toBeCloseTo(0.94)
})

test.each([[0.45, 0.3], [0.3, 0.6], [0.4, 0.285], [0.42, 0.5]])('inverse then forward returns to (%f, %f)', (reach, height) => {
  const q = inverse(arm, { reach, height, pitch: Math.PI / 2 })
  const tip = forward(arm, q)
  expect(tip.reach).toBeCloseTo(reach)
  expect(tip.height).toBeCloseTo(height)
  expect(tip.pitch).toBeCloseTo(Math.PI / 2)
})

test('points out of reach have no solution', () => {
  expect(inverse(arm, { reach: 2, height: 0.3, pitch: 1.5 })).toBeNull()
  expect(inverseAnyPitch(arm, { reach: 2, height: 0.3, pitch: 1.5 })).toBeNull()
})

test('solutions always respect the joint limits', () => {
  for (let reach = 0.1; reach < 0.6; reach += 0.05) {
    for (let height = 0.05; height < 0.9; height += 0.05) {
      const q = inverseAnyPitch(arm, { reach, height, pitch: 1.6 })
      for (const n in q ?? {}) {
        expect(q[n]).toBeGreaterThanOrEqual(arm.limits[n][0])
        expect(q[n]).toBeLessThanOrEqual(arm.limits[n][1])
      }
    }
  }
})
