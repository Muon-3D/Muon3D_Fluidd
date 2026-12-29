import { expect, it, vi } from 'vitest'
import { createAdapter } from '../adapters'
import { foreignTemperature, trackTemperatures } from '../temperatures'
import type { DirectKind, ForeignPrinterRecord } from '../types'

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch: vi.fn() }))

function setup (kind: DirectKind, login = new Response('{"name":"local","session":"session"}')) {
  const sockets: FakeSocket[] = []
  const send = vi.fn()

  class FakeSocket {
    static readonly OPEN = 1
    static readonly CLOSING = 2

    readyState = 0
    onopen: (() => void) | null = null
    onclose: (() => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    send = send

    constructor () {
      sockets.push(this)
      queueMicrotask(() => {
        this.readyState = FakeSocket.OPEN
        this.onopen?.()
      })
    }

    close () { this.readyState = 3 }

    message (data: string) { this.onmessage?.({ data }) }
  }

  const record: ForeignPrinterRecord = {
    id: kind,
    kind,
    name: kind,
    host: '192.168.1.50',
    via: 'direct',
    formFactor: 'bed-slinger',
    credentialsRef: null,
    addedAt: 0
  }
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('/api/login') ? login : new Response('{}')
  )
  const adapter = createAdapter(record, null, { fetch, WebSocket: FakeSocket as unknown as typeof WebSocket })
  return { adapter, sockets, send, fetch, record }
}

const kinds: DirectKind[] = ['creality', 'elegoo-cc', 'moonraker', 'octoprint']

it.each(kinds)('%s ignores a null WebSocket frame without changing status', async kind => {
  const { adapter, sockets } = setup(kind)
  try {
    await adapter.connect()
    const status = adapter.status
    expect(() => sockets[0].message('null')).not.toThrow()
    expect(adapter.status).toBe(status)
  } finally {
    adapter.close()
  }
})

async function expectOctoPrintPolling (login: Response) {
  const { adapter, sockets, send, fetch } = setup('octoprint', login)
  try {
    await expect(adapter.connect()).resolves.toBeUndefined()
    expect(sockets).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith('http://192.168.1.50/api/job', expect.anything())
    expect(fetch).toHaveBeenCalledWith('http://192.168.1.50/api/printer', expect.anything())
  } finally {
    adapter.close()
  }
}

it.each([
  '{}',
  'null',
  '{"name":"local"}',
  '{"session":"session"}',
  '{"name":123,"session":"session"}',
  '{"name":"local","session":" "}',
  '{'
])('OctoPrint polls after receiving malformed login body %s', async body => {
  await expectOctoPrintPolling(new Response(body))
})

it('OctoPrint polls after receiving HTTP 204 from login', async () => {
  await expectOctoPrintPolling(new Response(null, { status: 204 }))
})

it.each(['notify_klippy_shutdown', 'notify_klippy_disconnected'])('keeps the last reading old across %s and a camera update', async method => {
  const { adapter, sockets } = setup('moonraker')
  vi.useFakeTimers()
  try {
    let latest = adapter.status
    adapter.onStatus(trackTemperatures(status => { latest = status }))
    await adapter.connect()
    const tempsAt = Date.now()
    sockets[0].message(JSON.stringify({ result: { status: { extruder: { temperature: 75, target: 0 } } } }))
    expect(latest).toMatchObject({ tempsAt, temps: [{ actual: 75 }], tempsExpired: false })
    vi.advanceTimersByTime(1000)
    sockets[0].message(JSON.stringify({ method }))
    expect(latest).toMatchObject({ state: 'error', tempsAt, tempsExpired: true, temps: [{ actual: 75 }] })
    ;(adapter as any).setStatus({ cameraUrl: null, state: 'idle' })
    expect(latest).toMatchObject({ tempsAt, tempsExpired: true })
    sockets[0].message(JSON.stringify({ method: 'notify_status_update', params: [{ extruder: { temperature: 54 } }] }))
    vi.advanceTimersByTime(19999)
    expect(latest).toMatchObject({ tempsAt: tempsAt + 1000, tempsExpired: false })
    vi.advanceTimersByTime(1)
    expect(latest).toMatchObject({ tempsExpired: true, state: 'idle' })
  } finally {
    adapter.close()
    vi.useRealTimers()
  }
})

const cold = {
  creality: { nozzleTemp: 23, targetNozzleTemp: 0 },
  'elegoo-cc': { Status: { TempOfNozzle: 23, TempTargetNozzle: 0 } },
  moonraker: { result: { status: { extruder: { temperature: 23, target: 0 } } } },
  octoprint: { current: { temps: [{ tool0: { actual: 23, target: 0 } }] } }
}

it.each([
  ['creality', { ModeCode: 'heart_beat' }],
  ['creality', 'ok'],
  ['elegoo-cc', { Topic: 'sdcp/response/', Data: { Cmd: 0, Data: { Ack: 0 } } }],
  ['elegoo-cc', { Status: { CurrentStatus: [0] } }],
  ['moonraker', { method: 'notify_proc_stat_update', params: [{}] }],
  ['octoprint', { event: { type: 'Connected' } }],
  ['octoprint', { current: { temps: {} } }],
  ['octoprint', { current: { temps: [] } }]
] as const)('%s keeps steady readings live on %j until twenty seconds of silence', async (kind, reply) => {
  const { adapter, sockets, record } = setup(kind)
  vi.useFakeTimers()
  try {
    let latest = adapter.status
    adapter.onStatus(trackTemperatures(status => { latest = status }))
    await adapter.connect()
    sockets[0].message(JSON.stringify(cold[kind]))
    const line = () => foreignTemperature({}, record, latest, latest.temps[0])
    expect(line()).toBe('23° Off')
    const receive = () => sockets[0].message(typeof reply === 'string' ? reply : JSON.stringify(reply))
    vi.advanceTimersByTime(15000)
    receive()
    const tempsAt = Date.now()
    vi.advanceTimersByTime(19999)
    expect(latest).toMatchObject({ tempsAt, tempsExpired: false, temps: [{ actual: 23 }] })
    expect(line()).toBe('23° Off')
    vi.advanceTimersByTime(1)
    expect(line()).toMatch(/^Old 23° · /)
    receive()
    expect(line()).toBe('23° Off')
  } finally {
    adapter.close()
    vi.useRealTimers()
  }
})

it('does not renew a reading on a camera patch, request, socket open or late frame from the old socket', async () => {
  const { adapter, sockets } = setup('creality')
  vi.useFakeTimers()
  try {
    let latest = adapter.status
    adapter.onStatus(trackTemperatures(status => { latest = status }))
    await adapter.connect()
    sockets[0].message(JSON.stringify(cold.creality))
    const tempsAt = Date.now()
    vi.advanceTimersByTime(19000)
    sockets[0].message('{"cameraUrl":"/stream"}')
    await adapter.pause()
    sockets[0].message('null')
    sockets[0].message('{')
    vi.advanceTimersByTime(1000)
    expect(latest).toMatchObject({ tempsAt, tempsExpired: true })
    const reconnect = adapter.connect()
    expect(latest).toMatchObject({ state: 'connecting', tempsExpired: true })
    await reconnect
    sockets[0].message('ok')
    expect(latest).toMatchObject({ state: 'idle', tempsAt, tempsExpired: true })
    sockets[1].message('ok')
    expect(latest.tempsExpired).toBe(false)
    sockets[1].message('{"err":{"errcode":1}}')
    sockets[1].message('ok')
    expect(latest).toMatchObject({ state: 'error', tempsExpired: true })
  } finally {
    adapter.close()
    vi.useRealTimers()
  }
})

it('renews retained OctoPrint readings on completed polls and expires them while requests hang', async () => {
  const { adapter, fetch } = setup('octoprint')
  vi.useFakeTimers()
  try {
    let latest = adapter.status
    adapter.onStatus(trackTemperatures(status => { latest = status }))
    let answer: object = { temperature: { tool0: { actual: 23, target: 0 } } }
    fetch.mockImplementation(async url => Response.json(url.endsWith('/api/printer') ? answer : {}))
    await adapter.connect()
    answer = { state: { text: 'Operational' } }
    await vi.advanceTimersByTimeAsync(21000)
    expect(latest).toMatchObject({ tempsAt: Date.now(), tempsExpired: false, temps: [{ actual: 23 }] })
    answer = { temperature: {} }
    await vi.advanceTimersByTimeAsync(3000)
    expect(latest).toMatchObject({ tempsAt: Date.now(), temps: [{ actual: 23 }] })
    fetch.mockImplementation(() => new Promise<Response>(() => {}))
    await vi.advanceTimersByTimeAsync(20000)
    expect(latest).toMatchObject({ state: 'idle', tempsExpired: true })
  } finally {
    adapter.close()
    vi.useRealTimers()
  }
})

it('keeps readings old through disconnect, automatic reconnect and a camera response until a printer reply', async () => {
  const { adapter, sockets } = setup('elegoo-cc')
  vi.useFakeTimers()
  try {
    let latest = adapter.status
    adapter.onStatus(trackTemperatures(status => { latest = status }))
    await adapter.connect()
    sockets[0].message(JSON.stringify(cold['elegoo-cc']))
    const tempsAt = Date.now()
    sockets[0].onclose?.()
    expect(latest).toMatchObject({ state: 'offline', tempsExpired: true })
    await vi.advanceTimersByTimeAsync(2000)
    sockets[1].message('{"Topic":"sdcp/response/","Data":{"Cmd":386,"Data":{"VideoUrl":"/stream"}}}')
    expect(latest).toMatchObject({ state: 'idle', tempsAt, tempsExpired: true })
    sockets[1].message('{"Topic":"sdcp/response/","Data":{"Cmd":1}}')
    expect(latest).toMatchObject({ tempsAt: Date.now(), tempsExpired: false })
  } finally {
    adapter.close()
    vi.useRealTimers()
  }
})
