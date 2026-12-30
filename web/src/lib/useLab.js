import { create } from 'zustand'
import { GatewayClient, sessionUrl } from './gatewayClient.js'
import { fire } from './impulses.js'
import { Playback } from './playback.js'

const LOG_SIZE = 30
const PANEL_MS = 100 // panels refresh 10 times a second, the 3D scene uses `playback`
const CHANNEL = { drive: 'wheels', joints: 'arm', gripper: 'gripper' }

export const playback = new Playback()
let client = null
let lastPanel = 0
let logId = 0

export const useLab = create((set, get) => ({
  status: 'connecting',
  reason: '',
  hello: null,
  state: null, // latest robot state, throttled for the panels
  exercise: null,
  celebration: null, // { kind: 'step' | 'complete', at }
  log: [],

  open(options = {}) {
    client?.close()
    playback.clear()
    set({ status: 'connecting', reason: '', hello: null, state: null, exercise: null, celebration: null, log: [] })
    client = new GatewayClient({
      url: sessionUrl(),
      ...options,
      onStatus: (status, reason = '') => set({ status, reason }),
      onMessage: (message) => receive(message, set, get),
    })
    client.connect()
  },
  close() {
    client?.close()
    client = null
  },
  send: (type, values) => client?.send(type, values) ?? null,
}))

function receive(message, set, get) {
  if (message.type === 'state') {
    const now = performance.now()
    playback.push(message, now / 1000)
    if (message.event) set({ celebration: { kind: message.event, id: message.exercise.id, at: now } })
    const powerChanged = message.powered !== get().state?.powered
    if (now - lastPanel < PANEL_MS && !message.event && !powerChanged) return
    lastPanel = now
    set({ state: message, exercise: message.exercise })
  } else if (message.type === 'ack') {
    acknowledge(message, set)
  } else if (message.type === 'hello') {
    set({ hello: { ...message, at: Date.now() } })
  } else if (message.type === 'starting') {
    if (get().state) {
      playback.clear()
      set({ state: null })
    }
  }
}

function acknowledge({ kind, status, detail }, set) {
  const channels = CHANNEL[kind] ? [CHANNEL[kind]] : ['start', 'stop', 'reset'].includes(kind) ? ['wheels', 'arm', 'gripper'] : []
  channels.forEach((c) => fire(c, status))
  set((s) => {
    const last = s.log[0]
    // Holding a button repeats one command many times: keep one line and count.
    if (last && last.kind === kind && last.status === status && last.detail === detail) {
      return { log: [{ ...last, count: last.count + 1 }, ...s.log.slice(1)] }
    }
    return { log: [{ id: ++logId, kind, status, detail, count: 1 }, ...s.log].slice(0, LOG_SIZE) }
  })
}
