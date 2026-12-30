import { GatewayClient } from '../src/lib/gatewayClient.js'

class FakeSocket {
  static all = []
  readyState = 1
  sent = []
  constructor() { FakeSocket.all.push(this) }
  send(text) { this.sent.push(JSON.parse(text)) }
  close() {}
  hello() { this.onmessage({ data: '{"type":"hello"}' }) }
}
const make = () => {
  const statuses = []
  const client = new GatewayClient({ url: 'ws://test', onStatus: (s, r) => statuses.push(r ? `${s}:${r}` : s), onMessage() {}, WebSocketClass: FakeSocket })
  client.connect()
  return { client, statuses, socket: () => FakeSocket.all.at(-1) }
}
beforeEach(() => { FakeSocket.all = []; vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

test('numbers every command', () => {
  const { client, socket } = make()
  expect([client.send('start'), client.send('drive', { linear: 0.1, angular: 0 })]).toEqual([1, 2])
  expect(socket().sent[1]).toEqual({ type: 'drive', seq: 2, linear: 0.1, angular: 0 })
})

test('reconnects after a dropped line', () => {
  const { statuses, socket } = make()
  socket().hello()
  socket().onclose({ code: 1006 })
  vi.advanceTimersByTime(600)
  expect(FakeSocket.all).toHaveLength(2)
  socket().hello()
  expect(statuses.at(-1)).toBe('online')
})

test('gives up after several tries', () => {
  const { statuses, socket } = make()
  for (let i = 0; i < 6; i++) { socket().onclose({ code: 1006 }); vi.advanceTimersByTime(9000) }
  expect(statuses.at(-1)).toBe('offline')
})

test.each([[4409, 'replaced'], [4410, 'ended:idle'], [4503, 'full'], [4401, 'signed-out']])('close code %i is final', (code, status) => {
  const { statuses, socket } = make()
  socket().onclose({ code, reason: code === 4410 ? 'idle' : '' })
  vi.advanceTimersByTime(20000)
  expect(FakeSocket.all).toHaveLength(1)
  expect(statuses.at(-1)).toBe(status)
})

test('sends nothing while the line is down', () => {
  const { client, socket } = make()
  socket().readyState = 0
  expect(client.send('start')).toBeNull()
})
