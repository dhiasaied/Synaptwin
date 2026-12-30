import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { DrivePad, velocity } from '../src/lab/DrivePad.jsx'
import { ExercisePanel } from '../src/lab/ExercisePanel.jsx'
import { frontRange } from '../src/lab/SensorPanel.jsx'
import { LastAnswer, PowerBar } from '../src/lab/StageBar.jsx'
import { useLab } from '../src/lib/useLab.js'
import { castRay } from '../src/lib/world.js'

const limits = { linear: 0.6, angular: 1.5 }
let send
beforeEach(() => {
  vi.useFakeTimers()
  send = vi.fn()
  useLab.setState({ send, status: 'online', hello: { limits }, state: { powered: true }, exercise: null, log: [], celebration: null })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

test('holding a direction repeats the command, letting go sends zero', () => {
  render(<DrivePad />)
  const up = screen.getByRole('button', { name: 'Drive forward' })
  fireEvent.pointerDown(up, { button: 0, pointerId: 1 })
  act(() => vi.advanceTimersByTime(350))
  expect(send.mock.calls.length).toBeGreaterThanOrEqual(4)
  expect(send).toHaveBeenLastCalledWith('drive', { linear: 0.3, angular: 0 })
  fireEvent.pointerUp(up, { pointerId: 1 })
  expect(send).toHaveBeenLastCalledWith('drive', { linear: 0, angular: 0 })
  const calls = send.mock.calls.length
  act(() => vi.advanceTimersByTime(500))
  expect(send.mock.calls.length).toBe(calls)
})

test('switching to another window stops the robot', () => {
  render(<DrivePad />)
  fireEvent.keyDown(window, { key: 'w' })
  expect(send).toHaveBeenLastCalledWith('drive', { linear: 0.3, angular: 0 })
  fireEvent.blur(window)
  expect(send).toHaveBeenLastCalledWith('drive', { linear: 0, angular: 0 })
})

test('the drive pad is off while the motors are off', () => {
  useLab.setState({ state: { powered: false } })
  render(<DrivePad />)
  expect(screen.getByRole('button', { name: 'Turn left' }).disabled).toBe(true)
})

test('velocity never asks for more than the limits', () => {
  const v = velocity(new Set(['up', 'left']), 0.6, limits)
  expect(v.linear).toBe(0.6)
  expect(v.angular).toBeLessThanOrEqual(1.5)
  expect(velocity(new Set(['up', 'down']), 0.6, limits).linear).toBe(0)
})

test('Escape sends Stop', () => {
  render(<PowerBar />)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(send).toHaveBeenCalledWith('stop')
})

test('a limited command is explained in words', () => {
  useLab.setState({ log: [{ id: 1, kind: 'drive', status: 'clamped', detail: 'Speed limited to 0.6 m/s.', count: 3 }] })
  render(<LastAnswer />)
  expect(screen.getByText('Drive limited')).toBeTruthy()
  expect(document.body.textContent).toContain('Speed limited to 0.6 m/s.')
})

test('the exercise panel shows the current step and its feedback', () => {
  const course = [{ id: 'a', title: 'First', skill: 'Drive', lesson: 'Lesson', minutes: 2, steps: [{ text: 'One', hint: 'h1' }, { text: 'Two', hint: 'h2' }] }]
  useLab.setState({ exercise: { id: 'a', step: 1, progress: 0.4, message: '0.60 m to go.', elapsed: 5, contacts: 0, complete: false } })
  render(<ExercisePanel course={course} />)
  expect(document.querySelector('[aria-current="step"]').textContent).toContain('Two')
  expect(screen.getByText('0.60 m to go.')).toBeTruthy()
})

test('front range is the median of the middle rays', () => {
  const ranges = Array(136).fill(5)
  ranges.splice(66, 5, 1, 1.1, 9, 1.2, 1.3)
  expect(frontRange(ranges)).toBe(1.2)
})

test('the landing page scan agrees with the gateway simulator', () => {
  const world = JSON.parse(readFileSync('../ros2_ws/src/synaptwin_sim/config/world.json', 'utf8'))
  expect(castRay(world, -2.2, -1.4, Math.PI, 0.2)).toBeCloseTo(0.8)
  expect(castRay(world, -2.2, -0.1, 0, 0.2)).toBeCloseTo(1.35)
  expect(castRay(world, 0.9, 2.0, -Math.PI / 2, 0.2)).toBeCloseTo(1.1)
})
