import { beforeEach, describe, expect, it, vi } from 'vitest'
import CrealityAdapter, { CREALITY_CAPABILITIES } from '../creality'
import type { ForeignPrinterRecord } from '../../types'

const lanFetch = vi.hoisted(() => vi.fn(async () => new Response('{}')))

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch }))

class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = 0
  onopen: ((event: any) => void) | null = null
  onmessage: ((event: any) => void) | null = null
  onerror: ((event: any) => void) | null = null
  onclose: ((event: any) => void) | null = null
  sent: string[] = []
  close = vi.fn(() => { this.readyState = 3 })

  constructor (readonly url: string, readonly protocols?: string | string[]) {
    FakeWebSocket.instances.push(this)
  }

  send (data: unknown) {
    this.sent.push(String(data))
  }

  open () {
    this.readyState = 1
    this.onopen?.({})
  }

  message (data: unknown) {
    this.onmessage?.({ data })
  }
}

const record = (host = '192.168.1.30'): ForeignPrinterRecord => ({
  id: 'creality-1',
  kind: 'creality',
  name: 'Creality printer',
  host,
  via: 'direct',
  formFactor: 'open-frame',
  credentialsRef: null,
  addedAt: 1
})

const makeAdapter = (host?: string) => new CrealityAdapter(record(host), {
  fetch: vi.fn(async () => new Response('{}')),
  WebSocket: FakeWebSocket as unknown as typeof WebSocket
})

async function connect (adapter: CrealityAdapter) {
  const promise = adapter.connect()
  const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
  socket.open()
  await promise
  return socket
}

beforeEach(() => {
  FakeWebSocket.instances.length = 0
})

describe('CrealityAdapter identity', () => {
  it('reports the creality kind and its exact capabilities', () => {
    const adapter = makeAdapter()
    expect(adapter.kind).toBe('creality')
    expect(adapter.capabilities).toBe(CREALITY_CAPABILITIES)
    expect(CREALITY_CAPABILITIES).toEqual({
      pauseResume: true,
      stop: true,
      camera: true,
      listFiles: false,
      printFromStorage: false,
      upload: false
    })
    expect(adapter.status).toMatchObject({ state: 'connecting', file: null, progress: null, temps: [] })
  })

  it('exposes no file listing, print-from-storage or upload operation', () => {
    const adapter = makeAdapter() as any
    expect(adapter.listFiles).toBeUndefined()
    expect(adapter.printFile).toBeUndefined()
    expect(adapter.upload).toBeUndefined()
  })
})

describe('CrealityAdapter connect', () => {
  it.each(['192.168.1.30', '192.168.1.30:8080', 'printer.local:1234'])('dials ws://<host without port>:9999 with the wsslicer subprotocol for %s', async host => {
    const adapter = makeAdapter(host)
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe(`ws://${host.replace(/:\d+$/, '')}:9999`)
    expect(socket.protocols).toBe('wsslicer')
    socket.open()
    await promise
    adapter.close()
  })

  it('asks for the printer parameters as soon as the socket opens', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    expect(socket.sent).toEqual(['{"method":"get","params":{"ReqPrinterPara":1}}'])
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })
})

describe('CrealityAdapter status mapping', () => {
  it('maps a full telemetry payload to printing, file, progress, time left, temps and camera', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({
      state: 1,
      printFileName: 'benchy.gcode',
      printProgress: 55,
      printLeftTime: 1800,
      nozzleTemp: 209,
      targetNozzleTemp: 210,
      bedTemp0: 59,
      targetBedTemp0: 60,
      cameraUrl: 'http://192.168.1.30:8080/stream'
    }))
    expect(adapter.status).toEqual({
      state: 'printing',
      message: null,
      file: 'benchy.gcode',
      progress: 0.55,
      timeLeft: 1800,
      temps: [
        { id: 'nozzle', actual: 209, target: 210 },
        { id: 'bed', actual: 59, target: 60 }
      ],
      cameraUrl: 'http://192.168.1.30:8080/stream'
    })
    adapter.close()
  })

  it.each([[5, 'paused'], [0, 'idle'], [2, 'idle'], [99, 'idle']])('maps state code %s to %s', async (code, want) => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ state: code }))
    expect(adapter.status.state).toBe(want)
    adapter.close()
  })

  it('reads state codes sent as strings', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ state: '1' }))
    expect(adapter.status.state).toBe('printing')
    adapter.close()
  })

  it('an error code wins over printing and carries the printer error text', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ state: 1, err: { errcode: 12, errinfo: 'Nozzle fault' } }))
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toBe('Nozzle fault')
    adapter.close()
  })

  it('falls back to a generic message when an error has no errinfo', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ err: { errcode: '3' } }))
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toBe('Printer error')
    adapter.close()
  })

  it('does not treat a zero errcode as an error and clears the message', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ err: { errcode: 1, errinfo: 'fault' } }))
    expect(adapter.status.state).toBe('error')
    socket.message(JSON.stringify({ state: 1, err: { errcode: 0, errinfo: '' } }))
    expect(adapter.status.state).toBe('printing')
    expect(adapter.status.message).toBeNull()
    adapter.close()
  })

  it('merges later telemetry over earlier, keeping fields it does not mention', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({
      state: 1,
      printFileName: 'part.gcode',
      printProgress: 20,
      printLeftTime: 600,
      nozzleTemp: 200,
      targetNozzleTemp: 210,
      bedTemp0: 55,
      targetBedTemp0: 60
    }))
    socket.message(JSON.stringify({ bedTemp0: 58 }))
    expect(adapter.status).toMatchObject({
      state: 'printing',
      file: 'part.gcode',
      progress: 0.2,
      timeLeft: 600,
      temps: [
        { id: 'nozzle', actual: 200, target: 210 },
        { id: 'bed', actual: 58, target: 60 }
      ]
    })
    adapter.close()
  })

  it('clamps percent progress and nulls non-numeric progress and time left', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ printProgress: 140, printLeftTime: 'soon' }))
    expect(adapter.status.progress).toBe(1)
    expect(adapter.status.timeLeft).toBeNull()
    socket.message(JSON.stringify({ printProgress: 'half', printLeftTime: 0 }))
    expect(adapter.status.progress).toBeNull()
    expect(adapter.status.timeLeft).toBe(0)
    adapter.close()
  })

  it('drops non-numeric temperatures and nulls a missing target', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ nozzleTemp: 'hot', targetNozzleTemp: 210, bedTemp0: 59 }))
    expect(adapter.status.temps).toEqual([{ id: 'bed', actual: 59, target: null }])
    adapter.close()
  })

  it('prefers cameraUrl over videoUrl and keeps a retained camera after later telemetry', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ videoUrl: 'http://192.168.1.30/from-video', cameraUrl: 'http://192.168.1.30/from-camera' }))
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.30/from-camera')
    socket.message(JSON.stringify({ state: 1 }))
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.30/from-camera')
    adapter.close()
  })

  it('uses videoUrl when there is no cameraUrl and ignores a public camera URL', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ videoUrl: 'https://camera.example/stream' }))
    expect(adapter.status.cameraUrl).toBeNull()
    socket.message(JSON.stringify({ videoUrl: 'http://192.168.1.31/stream' }))
    // The public URL was merged into telemetry too, so the local one replaces it.
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.31/stream')
    adapter.close()
  })

  it('ignores the plain ok acknowledgement and malformed JSON', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const before = { ...adapter.status }
    socket.message('ok')
    socket.message('{not json')
    socket.message('heart_beat-ish but not json')
    expect(adapter.status).toEqual(before)
    expect(socket.sent).toEqual(['{"method":"get","params":{"ReqPrinterPara":1}}'])
    adapter.close()
  })

  it('answers a heart_beat with ok and does not treat it as telemetry', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(JSON.stringify({ ModeCode: 'heart_beat', state: 1, printFileName: 'nope.gcode' }))
    expect(socket.sent).toEqual(['{"method":"get","params":{"ReqPrinterPara":1}}', 'ok'])
    expect(adapter.status.state).toBe('idle')
    expect(adapter.status.file).toBeNull()
    adapter.close()
  })
})

describe('CrealityAdapter commands', () => {
  it('sends pause, resume and stop as set commands and resolves at once', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    await expect(adapter.pause()).resolves.toBeUndefined()
    await expect(adapter.resume()).resolves.toBeUndefined()
    await expect(adapter.stop()).resolves.toBeUndefined()
    expect(socket.sent.slice(1)).toEqual([
      '{"method":"set","params":{"pause":1}}',
      '{"method":"set","params":{"pause":0}}',
      '{"method":"set","params":{"stop":1}}'
    ])
    adapter.close()
  })

  it('throws Printer is offline when a command is sent before connecting', () => {
    const adapter = makeAdapter()
    expect(() => adapter.pause()).toThrow('Printer is offline')
    expect(() => adapter.resume()).toThrow('Printer is offline')
    expect(() => adapter.stop()).toThrow('Printer is offline')
    expect(FakeWebSocket.instances).toHaveLength(0)
  })

  it('throws Printer is offline after the adapter is closed', async () => {
    const adapter = makeAdapter()
    await connect(adapter)
    adapter.close()
    expect(() => adapter.pause()).toThrow('Printer is offline')
  })
})
