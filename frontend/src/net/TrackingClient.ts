import type { FramePacket } from '../types'

export interface ClientHandlers {
  onFrame: (packet: FramePacket, image: ImageBitmap) => void
  onCamera: (on: boolean) => void
  onConnection: (connected: boolean) => void
  onError: (message: string) => void
}

export class TrackingClient {
  private ws: WebSocket | null = null
  private closed = false
  private retry = 0

  constructor(private handlers: ClientHandlers, private url = 'ws://127.0.0.1:8765') {}

  connect() {
    this.closed = false
    const ws = new WebSocket(this.url)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onopen = () => this.handlers.onConnection(true)
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return
      this.handlers.onConnection(false)
      this.retry = window.setTimeout(() => this.connect(), 1000)
    }
    ws.onmessage = async (e) => {
      if (typeof e.data === 'string') {
        const msg = JSON.parse(e.data)
        if (msg.type === 'camera') this.handlers.onCamera(msg.on)
        if (msg.type === 'error') this.handlers.onError(msg.message)
        return
      }
      const buf = e.data as ArrayBuffer
      const headerLength = new DataView(buf).getUint32(0, true)
      try {
        const packet: FramePacket = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLength)))
        const image = await createImageBitmap(new Blob([new Uint8Array(buf, 4 + headerLength)], { type: 'image/jpeg' }))
        this.handlers.onFrame(packet, image)
      } finally {
        this.send({ type: 'ack' }) // only now may the server send another
      }
    }
  }

  send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }
  close() {
    this.closed = true
    clearTimeout(this.retry)
    this.ws?.close()
  }
}
