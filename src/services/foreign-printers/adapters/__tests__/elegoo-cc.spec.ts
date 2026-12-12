import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ElegooCentauriAdapter, { ELEGOO_CC_CAPABILITIES } from '../elegoo-cc'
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
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }

  fail () {
    this.onerror?.({})
  }
}

const NOW = 1_700_000_000_000

const record = (extra: Partial<ForeignPrinterRecord> = {}): ForeignPrinterRecord => ({
  id: 'elegoo-1',
  kind: 'elegoo-cc',
  name: 'Centauri',
  host: '192.168.1.40',
  via: 'direct',
  formFactor: 'enclosed',
  credentialsRef: null,
  addedAt: 1,
  ...extra
})

const makeAdapter = (rec: ForeignPrinterRecord = record()) => new ElegooCentauriAdapter(rec, {
  fetch: vi.fn(async () => new Response('{}')),
  WebSocket: FakeWebSocket as unknown as typeof WebSocket,
  now: () => NOW
})

async function connect (adapter: ElegooCentauriAdapter) {
  const promise = adapter.connect()
  const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
  socket.open()
  await promise
  return socket
}

const envelopes = (socket: FakeWebSocket) => socket.sent.map(text => JSON.parse(text))

const respond = (socket: FakeWebSocket, cmd: number, data: Record<string, unknown>, requestId?: string) => {
  socket.message({
    Topic: 'sdcp/response/mainboard-1',
    Data: {
      Cmd: cmd,
      ...(requestId !== undefined ? { RequestID: requestId } : {}),
      Data: data
    }
  })
}

beforeEach(() => {
  FakeWebSocket.instances.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ElegooCentauriAdapter identity', () => {
  it('reports the elegoo-cc kind and its exact capabilities', () => {
    const adapter = makeAdapter()
    expect(adapter.kind).toBe('elegoo-cc')
    expect(adapter.capabilities).toBe(ELEGOO_CC_CAPABILITIES)
    expect(ELEGOO_CC_CAPABILITIES).toEqual({
      pauseResume: true,
      stop: true,
      camera: true,
      listFiles: true,
      printFromStorage: true,
      upload: false
    })
    expect((adapter as any).upload).toBeUndefined()
    expect(adapter.status).toMatchObject({ state: 'connecting', temps: [] })
  })
})

describe('ElegooCentauriAdapter connect', () => {
  it.each(['192.168.1.40', '192.168.1.40:8080', 'centauri.local:9000'])('dials ws://<host without port>:3030/websocket for %s', async host => {
    const adapter = makeAdapter(record({ host }))
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe(`ws://${host.replace(/:\d+$/, '')}:3030/websocket`)
    expect(socket.protocols).toBeUndefined()
    socket.open()
    await promise
    adapter.close()
  })

  it('sends status, mainboard and camera-enable commands on open, in order', async () => {
    const adapter = makeAdapter(record({ serial: 'mainboard-9' }))
    const socket = await connect(adapter)
    const sent = envelopes(socket)
    expect(sent.map(env => env.Data.Cmd)).toEqual([1, 0, 386])
    expect(sent[2].Data.Data).toEqual({ Enable: 1 })
    for (const env of sent) {
      expect(env.Id).toBe('')
      expect(env.Topic).toBe('sdcp/request/mainboard-9')
      expect(env.Data.MainboardID).toBe('mainboard-9')
      expect(env.Data.TimeStamp).toBe(Math.floor(NOW / 1000))
      expect(env.Data.From).toBe(1)
      expect(env.Data.RequestID).toMatch(/^[a-f0-9]{32}$/)
    }
    const ids = sent.map(env => env.Data.RequestID)
    expect(new Set(ids).size).toBe(ids.length)
    adapter.close()
  })

  it('addresses open commands to an empty mainboard id before the serial is learned', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    for (const env of envelopes(socket)) {
      expect(env.Topic).toBe('sdcp/request/')
      expect(env.Data.MainboardID).toBe('')
    }
    adapter.close()
  })
})

describe('ElegooCentauriAdapter status mapping', () => {
  it('maps a printing payload: file, percent progress, ticks to time left, all three temps', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({
      MainboardID: 'mainboard-1',
      Status: {
        CurrentStatus: [1],
        TempOfNozzle: 209,
        TempTargetNozzle: 210,
        TempOfHotbed: 59,
        TempTargetHotbed: 60,
        TempOfBox: 38,
        TempTargetBox: 40,
        PrintInfo: {
          Status: 13,
          Filename: 'benchy.gcode',
          Progress: 42.5,
          CurrentTicks: 100,
          TotalTicks: 400
        }
      }
    })
    expect(adapter.status).toEqual({
      state: 'printing',
      message: null,
      file: 'benchy.gcode',
      progress: 0.425,
      timeLeft: 300,
      temps: [
        { id: 'nozzle', actual: 209, target: 210 },
        { id: 'bed', actual: 59, target: 60 },
        { id: 'chamber', actual: 38, target: 40 }
      ],
      cameraUrl: null
    })
    adapter.close()
  })

  it('uses a string CurrentStatus label as the message', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: ['Printing from SD card'], PrintInfo: { Status: 13 } } })
    expect(adapter.status.state).toBe('printing')
    expect(adapter.status.message).toBe('Printing from SD card')
    adapter.close()
  })

  it.each([5, 6, 26])('maps PrintInfo status %s to paused', async code => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: code } } })
    expect(adapter.status.state).toBe('paused')
    adapter.close()
  })

  it.each([8, 9])('maps PrintInfo status %s to idle', async code => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: code } } })
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })

  it('maps checking (10), a bare printing flag, and code 0 to printing / printing / idle', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 10 } } })
    expect(adapter.status.state).toBe('printing')
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 27 } } })
    expect(adapter.status.state).toBe('printing')
    socket.message({ Status: { CurrentStatus: [], PrintInfo: { Status: 0 } } })
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })

  it('lets a zero CurrentStatus label override a printing code', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [0], PrintInfo: { Status: 13 } } })
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })

  it('keeps the previous state for an unrecognised code that is not printing', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13 } } })
    expect(adapter.status.state).toBe('printing')
    socket.message({ Status: { CurrentStatus: [2], PrintInfo: { Status: 99 } } })
    expect(adapter.status.state).toBe('printing')
    adapter.close()
  })

  it.each([
    ['error code 14', { Status: { CurrentStatus: [1], PrintInfo: { Status: 14 } } }],
    ['a nonzero ErrorNumber', { Status: { CurrentStatus: [1], PrintInfo: { Status: 13, ErrorNumber: 7 } } }],
    ['an error label', { Status: { CurrentStatus: ['Print failed'], PrintInfo: { Status: 13 } } }]
  ])('maps %s to error with the fixed message, over printing', async (_label, status) => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(status)
    expect(adapter.status.state).toBe('error')
    expect(adapter.status.message).toBe('The printer reported a print error.')
    adapter.close()
  })

  it('accepts PrintInfo status sent as a string', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: '6' } } })
    expect(adapter.status.state).toBe('paused')
    adapter.close()
  })

  it('falls back to elapsed/total ticks for progress when Progress is missing or unusable', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, Progress: 'half', CurrentTicks: 300, TotalTicks: 400 } } })
    expect(adapter.status.progress).toBe(0.75)
    expect(adapter.status.timeLeft).toBe(100)
    adapter.close()
  })

  it('clamps tick progress and never reports a negative time left', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, CurrentTicks: 500, TotalTicks: 400 } } })
    expect(adapter.status.progress).toBe(1)
    expect(adapter.status.timeLeft).toBe(0)
    adapter.close()
  })

  it('clamps percent progress into 0..1', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, Progress: 140 } } })
    expect(adapter.status.progress).toBe(1)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, Progress: -5 } } })
    expect(adapter.status.progress).toBe(0)
    adapter.close()
  })

  it('nulls progress and time left when ticks are missing or non-numeric', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, CurrentTicks: '100', TotalTicks: 400 } } })
    expect(adapter.status.progress).toBeNull()
    expect(adapter.status.timeLeft).toBeNull()
    adapter.close()
  })

  it('drops non-numeric temperatures and nulls a missing or non-numeric target', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({
      Status: {
        CurrentStatus: [1],
        TempOfNozzle: '209',
        TempTargetNozzle: 210,
        TempOfHotbed: 59,
        TempTargetBox: 40,
        PrintInfo: { Status: 13 }
      }
    })
    expect(adapter.status.temps).toEqual([{ id: 'bed', actual: 59, target: null }])
    adapter.close()
  })

  it('nulls a non-string filename', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ Status: { CurrentStatus: [1], PrintInfo: { Status: 13, Filename: 42 } } })
    expect(adapter.status.file).toBeNull()
    adapter.close()
  })

  it('learns the mainboard id and uses it for later commands', async () => {
    const rec = record()
    const adapter = makeAdapter(rec)
    const socket = await connect(adapter)
    socket.message({ MainboardID: 'mainboard-learned' })
    expect(rec.serial).toBe('mainboard-learned')
    const promise = adapter.pause()
    const command = envelopes(socket).at(-1)
    expect(command.Topic).toBe('sdcp/request/mainboard-learned')
    expect(command.Data.MainboardID).toBe('mainboard-learned')
    respond(socket, 129, { Ack: 0 }, command.Data.RequestID)
    await expect(promise).resolves.toBeUndefined()
    adapter.close()
  })

  it('does not overwrite a learned serial with an empty or non-string id', async () => {
    const rec = record({ serial: 'kept-serial' })
    const adapter = makeAdapter(rec)
    const socket = await connect(adapter)
    socket.message({ MainboardID: '' })
    socket.message({ MainboardID: 42 })
    expect(rec.serial).toBe('kept-serial')
    adapter.close()
  })

  it('ignores malformed JSON and messages without status, response or video', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const before = { ...adapter.status }
    socket.message('{not json')
    socket.message({ Topic: 'sdcp/status/mainboard-1' })
    socket.message({})
    expect(adapter.status).toEqual(before)
    adapter.close()
  })

  it.each([
    ['a top-level VideoUrl', { VideoUrl: 'rtsp://192.168.1.40:8554/live' }],
    ['a nested Data.Data.VideoUrl', { Data: { Data: { VideoUrl: 'http://192.168.1.40/stream' } } }],
    ['a Data.VideoUrl', { Data: { VideoUrl: 'http://192.168.1.40/other' } }]
  ])('takes the camera URL from %s', async (_label, message) => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message(message)
    expect(adapter.status.cameraUrl).not.toBeNull()
    adapter.close()
  })

  it('ignores a non-string or public camera URL', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.message({ VideoUrl: 42 })
    expect(adapter.status.cameraUrl).toBeNull()
    socket.message({ VideoUrl: 'https://camera.example/stream' })
    expect(adapter.status.cameraUrl).toBeNull()
    adapter.close()
  })
})

describe('ElegooCentauriAdapter acknowledged commands', () => {
  it('sends pause, resume, stop and print-from-storage with their envelope data', async () => {
    const adapter = makeAdapter(record({ serial: 'mainboard-1' }))
    const socket = await connect(adapter)
    socket.sent.length = 0

    const pause = adapter.pause()
    respond(socket, 129, { Ack: 0 })
    await expect(pause).resolves.toBeUndefined()

    const resume = adapter.resume()
    respond(socket, 131, { Ack: 0 })
    await expect(resume).resolves.toBeUndefined()

    const stop = adapter.stop()
    respond(socket, 130, { Ack: 0 })
    await expect(stop).resolves.toBeUndefined()

    const print = adapter.printFile('folder/part.gcode')
    respond(socket, 128, { Ack: 0 })
    await expect(print).resolves.toBeUndefined()

    const commands = envelopes(socket)
    expect(commands.map(env => env.Data.Cmd)).toEqual([129, 131, 130, 128])
    expect(commands.map(env => env.Data.Data)).toEqual([
      {},
      {},
      {},
      { Filename: '/local/folder/part.gcode', StartLayer: 0 }
    ])
    adapter.close()
  })

  it('does not double-prefix a print path that already starts with /local/', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.sent.length = 0
    const print = adapter.printFile('/local/part.gcode')
    expect(envelopes(socket).at(-1).Data.Data).toEqual({ Filename: '/local/part.gcode', StartLayer: 0 })
    respond(socket, 128, { Ack: 0 })
    await expect(print).resolves.toBeUndefined()
    adapter.close()
  })

  it('matches a response by RequestID even when another command is pending', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.sent.length = 0
    const pause = adapter.pause()
    const stop = adapter.stop()
    const [pauseEnv, stopEnv] = envelopes(socket)
    respond(socket, 130, { Ack: 0 }, stopEnv.Data.RequestID)
    await expect(stop).resolves.toBeUndefined()
    respond(socket, 129, { Ack: 0 }, pauseEnv.Data.RequestID)
    await expect(pause).resolves.toBeUndefined()
    adapter.close()
  })

  it.each([
    [1, 'The printer refused'],
    [2, 'File not found'],
    [7, 'The printer returned acknowledgement 7']
  ])('rejects a command whose acknowledgement is %s with %s', async (ack, message) => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const promise = adapter.pause()
    const assertion = expect(promise).rejects.toThrow(message as string)
    respond(socket, 129, { Ack: ack as number })
    await assertion
    adapter.close()
  })

  it('ignores a response for a command that is not pending', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    expect(() => respond(socket, 129, { Ack: 0 })).not.toThrow()
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })

  it('rejects a command the printer does not answer within 5 seconds', async () => {
    vi.useFakeTimers()
    const adapter = makeAdapter()
    const promise = adapter.connect()
    FakeWebSocket.instances[0].open()
    await promise
    const pause = adapter.pause()
    const assertion = expect(pause).rejects.toThrow('The printer did not answer command 129 within 5 seconds')
    vi.advanceTimersByTime(4999)
    vi.advanceTimersByTime(1)
    await assertion
    adapter.close()
  })

  it('rejects immediately when the socket is offline, and forgets the pending command', async () => {
    vi.useFakeTimers()
    const adapter = makeAdapter()
    await expect(adapter.pause()).rejects.toThrow('Printer is offline')
    vi.advanceTimersByTime(10000)
    adapter.close()
  })

  it('rejects pending commands when the socket drops or the adapter closes', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const pause = adapter.pause()
    const pauseAssertion = expect(pause).rejects.toThrow('Printer is offline')
    socket.fail()
    await pauseAssertion
    adapter.close()
  })

  it('rejects a pending command on close', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const print = adapter.printFile('part.gcode')
    const assertion = expect(print).rejects.toThrow('Printer is offline')
    adapter.close()
    await assertion
    expect(socket.close).toHaveBeenCalled()
  })
})

describe('ElegooCentauriAdapter listFiles', () => {
  it('requests /local with command 258 and maps path/name variants', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    socket.sent.length = 0
    const promise = adapter.listFiles()
    const command = envelopes(socket).at(-1)
    expect(command.Data.Cmd).toBe(258)
    expect(command.Data.Data).toEqual({ Url: '/local' })
    respond(socket, 258, {
      Ack: 0,
      Files: [
        { Path: '/local/a.gcode', Name: 'a.gcode' },
        { path: '/local/sub/b.gcode', name: 'b.gcode' },
        { Filename: '/local/sub/c.gcode' },
        {}
      ]
    }, command.Data.RequestID)
    await expect(promise).resolves.toEqual([
      { path: '/local/a.gcode', name: 'a.gcode' },
      { path: '/local/sub/b.gcode', name: 'b.gcode' },
      { path: '/local/sub/c.gcode', name: 'c.gcode' },
      { path: '', name: '' }
    ])
    adapter.close()
  })

  it.each(['FileList', 'files'])('also reads a %s payload key', async key => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const promise = adapter.listFiles()
    respond(socket, 258, { Ack: 0, [key]: [{ Path: '/local/x.gcode', Name: 'x.gcode' }] })
    await expect(promise).resolves.toEqual([{ path: '/local/x.gcode', name: 'x.gcode' }])
    adapter.close()
  })

  it('rejects the file listing when the printer refuses it', async () => {
    const adapter = makeAdapter()
    const socket = await connect(adapter)
    const promise = adapter.listFiles()
    const assertion = expect(promise).rejects.toThrow('The printer refused')
    respond(socket, 258, { Ack: 1 })
    await assertion
    adapter.close()
  })
})
