// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MoonrakerAdapter, { MOONRAKER_CAPABILITIES } from '../moonraker'
import type { ForeignCredentials, ForeignPrinterRecord } from '../../types'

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
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
}

const record = (host = '192.168.1.60'): ForeignPrinterRecord => ({
  id: 'moonraker-1',
  kind: 'moonraker',
  name: 'Klipper printer',
  host,
  via: 'direct',
  formFactor: 'bed-slinger',
  credentialsRef: null,
  addedAt: 1
})

const fakeResponse = (body: unknown, init: { ok?: boolean, status?: number } = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  json: vi.fn(async () => body)
})

const makeAdapter = (fetchMock: any = vi.fn(async () => fakeResponse({ result: { webcams: [] } })), credentials: ForeignCredentials | null = null, host?: string) =>
  new MoonrakerAdapter(record(host), credentials, {
    fetch: fetchMock,
    WebSocket: FakeWebSocket as unknown as typeof WebSocket
  })

async function connect (adapter: MoonrakerAdapter) {
  const promise = adapter.connect()
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error('adapter never opened a socket')
  socket.open()
  await promise
  return socket
}

async function flushMicrotasks (times = 30) {
  for (let i = 0; i < times; i++) await Promise.resolve()
}

const sha256Hex = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

beforeEach(() => {
  FakeWebSocket.instances.length = 0
})

describe('MoonrakerAdapter identity', () => {
  it('reports the moonraker kind and its exact capabilities', () => {
    const adapter = makeAdapter()
    expect(adapter.kind).toBe('moonraker')
    expect(adapter.capabilities).toBe(MOONRAKER_CAPABILITIES)
    expect(MOONRAKER_CAPABILITIES).toEqual({
      pauseResume: true,
      stop: true,
      camera: true,
      listFiles: true,
      printFromStorage: true,
      upload: true
    })
    expect(adapter.status).toMatchObject({ state: 'connecting', temps: [] })
  })
})

describe('MoonrakerAdapter connect', () => {
  it.each([
    ['192.168.1.60', 'ws://192.168.1.60:80/websocket'],
    ['192.168.1.60:7125', 'ws://192.168.1.60:7125/websocket'],
    ['printer.local', 'ws://printer.local:80/websocket']
  ])('dials %s as %s', async (host, url) => {
    const adapter = makeAdapter(vi.fn(async () => fakeResponse({ result: { webcams: [] } })), null, host)
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe(url)
    expect(socket.protocols).toBeUndefined()
    socket.open()
    await promise
    adapter.close()
  })

  it('identifies itself and subscribes to the printer objects on open', async () => {
    const adapter = makeAdapter(vi.fn(async () => fakeResponse({ result: { webcams: [] } })), { apiKey: 'key-1' })
    const socket = await connect(adapter)
    const [identify, subscribe] = socket.sent.map(text => JSON.parse(text))
    expect(identify).toEqual({
      jsonrpc: '2.0',
      method: 'server.connection.identify',
      params: {
        client_name: 'Muon3D Fluidd',
        version: '1',
        type: 'web',
        url: 'https://github.com/Muon-3D/Muon3D_Fluidd',
        api_key: 'key-1'
      },
      id: 1
    })
    expect(subscribe).toEqual({
      jsonrpc: '2.0',
      method: 'printer.objects.subscribe',
      params: {
        objects: {
          print_stats: null,
          virtual_sdcard: null,
          extruder: null,
          heater_bed: null,
          pause_resume: null
        }
      },
      id: 2
    })
    adapter.close()
  })

  it('omits api_key from the identify params when there are no credentials', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const identify = JSON.parse(socket.sent[0])
    expect(identify.params).not.toHaveProperty('api_key')
    adapter.close()
  })

  it('increments request ids across reconnects', async () => {
    const adapter = makeAdapter()
    const first = await connect(adapter)
    expect(JSON.parse(first.sent[0]).id).toBe(1)
    const secondPromise = adapter.connect()
    const second = FakeWebSocket.instances.at(-1)!
    second.open()
    await secondPromise
    expect(JSON.parse(second.sent[0]).id).toBe(3)
    expect(JSON.parse(second.sent[1]).id).toBe(4)
    adapter.close()
  })

  it('reads the first enabled webcam from /server/webcams/list', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({
      result: {
        webcams: [
          { name: 'off', enabled: false, stream_url: 'http://192.168.1.60/off' },
          { name: 'no-url', enabled: true },
          { name: 'on', enabled: true, stream_url: '/webcam/?action=stream' }
        ]
      }
    }))
    const adapter = makeAdapter(fetchMock, { apiKey: 'key-1' })
    await connect(adapter)
    await flushMicrotasks()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.60/server/webcams/list')
    expect(new Headers(init.headers).get('X-Api-Key')).toBe('key-1')
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.60/webcam/?action=stream')
    adapter.close()
  })

  it('also reads a top-level webcams list, and tolerates a failed camera read', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({ webcams: [{ stream_url: 'rtsp://192.168.1.60/live' }] }))
    const adapter = makeAdapter(fetchMock)
    await connect(adapter)
    await flushMicrotasks()
    expect(adapter.status.cameraUrl).toBe('rtsp://192.168.1.60/live')
    adapter.close()

    const failing = makeAdapter(vi.fn(async () => { throw new Error('no camera endpoint') }))
    await connect(failing)
    await flushMicrotasks()
    expect(failing.status.state).toBe('idle')
    expect(failing.status.cameraUrl).toBeNull()
    failing.close()
  })
})

describe('MoonrakerAdapter status mapping', () => {
  it('maps a result.status payload: state, file, progress, estimated time left and temps', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({
      jsonrpc: '2.0',
      id: 2,
      result: {
        status: {
          print_stats: { state: 'printing', filename: 'part.gcode', print_duration: 100, message: 'Printing' },
          virtual_sdcard: { progress: 0.25 },
          extruder: { temperature: 210, target: 215 },
          heater_bed: { temperature: 59, target: 60 }
        }
      }
    })
    expect(adapter.status).toMatchObject({
      state: 'printing',
      message: 'Printing',
      file: 'part.gcode',
      progress: 0.25,
      timeLeft: 300,
      temps: [
        { id: 'nozzle', actual: 210, target: 215 },
        { id: 'bed', actual: 59, target: 60 }
      ]
    })
    adapter.close()
  })

  it.each([
    ['Printing', 'printing'],
    ['paused', 'paused'],
    ['error', 'error'],
    ['complete', 'idle'],
    ['standby', 'idle'],
    ['', 'idle']
  ])('maps print_stats.state %j to %s', async (state, want) => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ method: 'notify_status_update', params: [{ print_stats: { state } }] })
    expect(adapter.status.state).toBe(want)
    adapter.close()
  })

  it('merges incremental notify_status_update payloads over earlier telemetry', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({
      method: 'notify_status_update',
      params: [{
        print_stats: { state: 'printing', filename: 'part.gcode', print_duration: 100 },
        virtual_sdcard: { progress: 0.25 },
        extruder: { temperature: 210, target: 215 },
        heater_bed: { temperature: 59, target: 60 }
      }]
    })
    socket.message({
      method: 'notify_status_update',
      params: [{ extruder: { temperature: 212 }, virtual_sdcard: { progress: 0.5 } }]
    })
    expect(adapter.status).toMatchObject({
      state: 'printing',
      file: 'part.gcode',
      progress: 0.5,
      timeLeft: 100,
      temps: [
        { id: 'nozzle', actual: 212, target: 215 },
        { id: 'bed', actual: 59, target: 60 }
      ]
    })
    adapter.close()
  })

  it('nulls time left at zero or unknown progress, and clamps progress', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ method: 'notify_status_update', params: [{ print_stats: { state: 'printing', print_duration: 100 }, virtual_sdcard: { progress: 0 } }] })
    expect(adapter.status.progress).toBe(0)
    expect(adapter.status.timeLeft).toBeNull()
    socket.message({ method: 'notify_status_update', params: [{ virtual_sdcard: { progress: 2 } }] })
    expect(adapter.status.progress).toBe(1)
    expect(adapter.status.timeLeft).toBe(0)
    socket.message({ method: 'notify_status_update', params: [{ virtual_sdcard: { progress: 'half' } }] })
    expect(adapter.status.progress).toBeNull()
    expect(adapter.status.timeLeft).toBeNull()
    adapter.close()
  })

  it('nulls an empty or non-string filename and drops non-numeric temperatures', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({
      method: 'notify_status_update',
      params: [{
        print_stats: { state: 'printing', filename: '' },
        extruder: { temperature: 'hot', target: 210 },
        heater_bed: { temperature: 59 }
      }]
    })
    expect(adapter.status.file).toBeNull()
    expect(adapter.status.temps).toEqual([{ id: 'bed', actual: 59, target: null }])
    socket.message({ method: 'notify_status_update', params: [{ print_stats: { filename: 42 } }] })
    expect(adapter.status.file).toBeNull()
    adapter.close()
  })

  it('reports a subscription error object by its message', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ jsonrpc: '2.0', id: 2, error: { code: 401, message: 'Unauthorized' } })
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toBe('Unauthorized')
    adapter.close()
  })

  it('falls back to a generic message when an error object has no message', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ id: 2, error: { code: 500 } })
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toBe('Moonraker rejected the request')
    adapter.close()
  })

  it.each(['notify_klippy_shutdown', 'notify_klippy_disconnected'])('maps %s to an unavailable error', async method => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ method, params: ['some detail'] })
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toContain('Klipper is unavailable')
    adapter.close()
  })

  it('ignores malformed JSON, unrelated notifications and payloads without objects', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ method: 'notify_status_update', params: [{ print_stats: { state: 'printing' } }] })
    const before = { ...adapter.status }
    socket.message('{not json')
    socket.message({ method: 'notify_gcode_response', params: ['ok'] })
    socket.message({ jsonrpc: '2.0', id: 1, result: 'ok' })
    socket.message({ method: 'notify_status_update', params: [] })
    expect(adapter.status).toEqual(before)
    adapter.close()
  })
})

describe('MoonrakerAdapter commands and files', () => {
  it.each([
    ['pause', '/printer/print/pause'],
    ['resume', '/printer/print/resume'],
    ['stop', '/printer/print/cancel']
  ] as const)('sends %s as a POST with an empty JSON body and the API key', async (method, path) => {
    const fetchMock = vi.fn(async () => fakeResponse(null, { status: 204 }))
    const adapter = makeAdapter(fetchMock, { apiKey: 'key-1' })
    await adapter[method]()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`http://192.168.1.60${path}`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{}')
    const headers = new Headers(init.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Api-Key')).toBe('key-1')
  })

  it('propagates an HTTP error from a command', async () => {
    const adapter = makeAdapter(vi.fn(async () => fakeResponse({}, { ok: false, status: 400 })))
    await expect(adapter.stop()).rejects.toThrow('HTTP 400')
  })

  it('starts a print by POSTing the filename', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(null, { status: 204 }))
    const adapter = makeAdapter(fetchMock)
    await adapter.printFile('folder/part.gcode')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.60/printer/print/start')
    expect(JSON.parse(init.body)).toEqual({ filename: 'folder/part.gcode' })
  })

  it('lists gcodes, deriving the name from the path and keeping only numeric size/modified', async () => {
    const fetchMock = vi.fn(async () => fakeResponse([{
      path: 'folder/part.gcode', size: 2048, modified: 1700000000
    }, {
      filename: 'other.gcode', size: 'big', modified: 'later'
    }, {}]))
    const adapter = makeAdapter(fetchMock)
    await expect(adapter.listFiles()).resolves.toEqual([
      { path: 'folder/part.gcode', name: 'part.gcode', size: 2048, modified: 1700000000 },
      { path: 'other.gcode', name: 'other.gcode', size: undefined, modified: undefined },
      { path: '', name: '', size: undefined, modified: undefined }
    ])
    expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.1.60/server/files/list?root=gcodes')
  })

  it('reads a result-wrapped file list and yields [] for a non-array answer', async () => {
    const wrapped = makeAdapter(vi.fn(async () => fakeResponse({ result: [{ path: 'a.gcode' }] })))
    await expect(wrapped.listFiles()).resolves.toEqual([
      { path: 'a.gcode', name: 'a.gcode', size: undefined, modified: undefined }
    ])
    const odd = makeAdapter(vi.fn(async () => fakeResponse({ unexpected: true })))
    await expect(odd.listFiles()).resolves.toEqual([])
    const empty = makeAdapter(vi.fn(async () => fakeResponse(null, { status: 204 })))
    await expect(empty.listFiles()).resolves.toEqual([])
  })

  it('uploads with a SHA-256 checksum first, then the file and root, and print=true only when asked', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({ item: { path: 'gcodes/part.gcode' } }))
    const adapter = makeAdapter(fetchMock, { apiKey: 'key-1' })
    const file = new File(['G28\n'], 'part.gcode')
    await adapter.upload(file, 'part.gcode', true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.60/server/files/upload')
    expect(init.method).toBe('POST')
    expect(init.cache).toBe('no-store')
    expect(init.headers).toEqual({ 'X-Api-Key': 'key-1' })
    const form = init.body as FormData
    expect([...form.keys()]).toEqual(['checksum', 'file', 'root', 'print'])
    expect(form.get('checksum')).toBe(await sha256Hex('G28\n'))
    expect((form.get('file') as File).name).toBe('part.gcode')
    expect(form.get('root')).toBe('gcodes')
    expect(form.get('print')).toBe('true')

    fetchMock.mockClear()
    await adapter.upload(file, 'part.gcode', false)
    const form2 = fetchMock.mock.calls[0][1].body as FormData
    expect([...form2.keys()]).toEqual(['checksum', 'file', 'root'])
  })

  it('throws HTTP <status> on a failed upload and sends no key header without credentials', async () => {
    const failing = makeAdapter(vi.fn(async () => fakeResponse({}, { ok: false, status: 507 })))
    await expect(failing.upload(new File(['x'], 'a.gcode'), 'a.gcode', false)).rejects.toThrow('HTTP 507')

    const fetchMock = vi.fn(async () => fakeResponse({}))
    const adapter = makeAdapter(fetchMock)
    await adapter.upload(new File(['x'], 'a.gcode'), 'a.gcode', false)
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined()
  })
})
