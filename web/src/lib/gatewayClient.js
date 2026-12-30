// The browser's only line to a robot: one WebSocket to the gateway, JSON in both directions.
// It knows nothing about ROS. See gateway/synaptwin_gateway/protocol.py for the other side.

const FINAL = {
  4401: 'signed-out',
  4409: 'replaced',
  4410: 'ended',
  4429: 'flooded',
  4503: 'full',
}
const RETRY_MS = [500, 1000, 2000, 4000, 8000]

export class GatewayClient {
  constructor({ url, onStatus, onMessage, onSend, WebSocketClass = WebSocket }) {
    Object.assign(this, { url, onStatus, onMessage, onSend, WebSocketClass })
    this.seq = 0
    this.tries = 0
    this.closed = false
  }

  connect() {
    this.closed = false
    this.onStatus(this.tries ? 'reconnecting' : 'connecting')
    const socket = new this.WebSocketClass(this.url)
    this.socket = socket
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.type === 'hello') {
        this.tries = 0
        this.onStatus('online')
      }
      this.onMessage(message)
    }
    socket.onclose = (event) => {
      if (this.closed || this.socket !== socket) return
      if (FINAL[event.code]) return this.onStatus(FINAL[event.code], event.reason)
      if (this.tries >= RETRY_MS.length) return this.onStatus('offline')
      this.onStatus('reconnecting')
      this.timer = setTimeout(() => this.connect(), RETRY_MS[this.tries++])
    }
  }

  /** Sends one command and returns its number, or null when there is no connection. */
  send(type, values = {}) {
    if (this.socket?.readyState !== 1) return null
    const seq = ++this.seq
    this.socket.send(JSON.stringify({ type, seq, ...values }))
    this.onSend?.(type, values)
    return seq
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.socket?.close()
  }
}

export const sessionUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/session`
