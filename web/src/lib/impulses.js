// A tiny event line between "a command was answered" and the 3D nerve that carries it.
const listeners = new Set()

/** channel: which nerve; tone: 'accepted' | 'clamped' | 'rejected' | 'sense' */
export const fire = (channel, tone = 'accepted') => listeners.forEach((fn) => fn(channel, tone))
export function onImpulse(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
