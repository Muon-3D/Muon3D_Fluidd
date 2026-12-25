import Vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrinterSocket } from '@/services/managed-transport'
import { WebSocketClient } from '@/plugins/socketClient'
import { askAfterOpen, askBeforeReconnect, type OpenPrinter } from '../after-open'
import { forgetAddresses, keptFor, noteSeen, seenThere } from '../connection-proof'
import { askWhoTheSocketIs, sendStop, useStopRoutes } from '../emergency-stop'

// KAN-13215: who is at the other end of the socket, asked once it is open and with the page's sign-in.

const m = vi.hoisted(() => ({
  identity: vi.fn(),
  different: vi.fn(),
  still: vi.fn(),
  stop: vi.fn(),
  said: vi.fn(),
  defaults: { baseURL: 'http://hazel.local', headers: { common: {} as Record<string, string> } }
}))
vi.mock('@/services/muon-cloud/identity-check', () => ({ verifyLocalIdentity: m.identity }))
vi.mock('@/services/muon-cloud/activate', () => ({ noteDifferentPrinter: m.different }))
// Where nothing else is said, the other printer is one this browser has.
vi.mock('../stop-ways', () => ({ knownPrinter: () => true }))
vi.mock('@/services/muon-cloud/direct-address', () => ({ stillTheSamePrinter: m.still }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: m.stop, serverMuonIdentity: m.said } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { defaults: m.defaults, accessOneshotTokenGet: async () => ({ data: { result: 'token' } }) } }))

const HERE = 'http://hazel.local'
const WS = 'ws://hazel.local/websocket'
const printer: OpenPrinter = { apiUrl: HERE, name: 'Hazel', endpointId: 'hazel' }
/** A password printer says who it is only to the page's sign-in. */
const locked = async (_url: string, _ids: unknown, _ms: number, headers?: Record<string, string>) => headers?.Authorization ? { verdict: 'match' } : { verdict: 'refused' }

class FakeSocket implements PrinterSocket {
  readyState = 0
  closed = false
  private readonly listeners = new Map<string, Array<(event: any) => void>>()
  send () {}
  close () { this.closed = true }
  addEventListener (type: string, listener: (event: any) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  open () {
    this.readyState = 1
    this.listeners.get('open')?.forEach(listener => listener({}))
  }
}

let socket: FakeSocket
let client: WebSocketClient

async function connect (open: OpenPrinter = printer, knows?: (id: string) => boolean) {
  client = new WebSocketClient({ url: WS, opened: (url: string, connection: object) => askAfterOpen(url, connection, open, knows) } as never)
  ;(Vue as any).$socket = client
  await client.connect(WS)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', vi.fn(() => (socket = new FakeSocket())))
  m.defaults.headers.common = {}
  m.identity.mockResolvedValue({ verdict: 'match' })
})
afterEach(() => {
  client?.close()
  useStopRoutes(null)
  forgetAddresses()
  delete (Vue as any).$socket
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('the question after opening', () => {
  it('is asked once the socket has opened, with its sign-in, and notes the printer there', async () => {
    m.defaults.headers.common.Authorization = 'Bearer key'
    await connect()
    expect(m.identity).not.toHaveBeenCalled()
    socket.open()
    await vi.advanceTimersByTimeAsync(10)
    expect(m.identity).toHaveBeenCalledOnce()
    expect(m.identity).toHaveBeenCalledWith(HERE, ['hazel'], expect.any(Number), { Authorization: 'Bearer key' })
    expect(seenThere('hazel', HERE)).toBe(true)
  })

  it('refused, it is asked again once the page has signed in', async () => {
    m.identity.mockImplementation(locked)
    await connect()
    socket.open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(m.identity).toHaveBeenCalledOnce()
    expect(seenThere('hazel', HERE)).toBe(false)
    m.defaults.headers.common.Authorization = 'Bearer key'
    await vi.advanceTimersByTimeAsync(1000)
    expect(seenThere('hazel', HERE)).toBe(true)
    expect(socket.closed).toBe(false)
  })

  it('a password printer, whose socket is signed in and says who it is, gives "stopped"', async () => {
    m.identity.mockResolvedValue({ verdict: 'refused' })
    m.said.mockResolvedValue({ endpoint_id: 'hazel' })
    m.stop.mockResolvedValue('ok')
    await connect()
    socket.open()
    useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => undefined, ways: () => [], whoIsAt: async () => ({ who: 'unknown' }) })
    await askWhoTheSocketIs(HERE)
    const store = { state: { config: { apiUrl: HERE } }, getters: {} }
    const outcome = sendStop({ id: 'hazel', apiUrl: HERE, name: 'Hazel', store })
    await vi.advanceTimersByTimeAsync(100)
    await expect(outcome).resolves.toBe('stopped')
  })

  it.each(['unknown', 'refused'])('the socket is kept when the answer is %s', async verdict => {
    m.identity.mockResolvedValue({ verdict })
    await connect()
    socket.open()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(socket.closed).toBe(false)
    expect(m.different).not.toHaveBeenCalled()
  })

  it('the socket is closed when another printer names itself', async () => {
    m.identity.mockResolvedValue({ verdict: 'mismatch', foundId: 'oak', foundName: 'Oak' })
    await connect()
    socket.open()
    await vi.advanceTimersByTimeAsync(10)
    expect(socket.closed).toBe(true)
    expect(m.different).toHaveBeenCalledWith('Hazel', 'hazel', 'hazel.local', 'oak', 'Oak')
  })

  it.each([['saved here or in the account', true], ['unknown here: perhaps the same one, installed afresh', false]])('another id at the address, %s', async (_, known) => {
    noteSeen('hazel', HERE)
    m.identity.mockResolvedValue({ verdict: 'mismatch', foundId: 'new-one', foundName: 'New' })
    await connect(printer, id => known && id === 'new-one')
    socket.open()
    const { connection } = (Vue as any).$socket
    await vi.advanceTimersByTimeAsync(60_000)
    expect(socket.closed).toBe(known)
    // The page that keeps its connection shows that printer from now on.
    expect(keptFor(connection)).toBe(known ? undefined : 'new-one')
    expect(m.different).toHaveBeenCalledTimes(known ? 1 : 0)
    // Either way a stop there is not called "Stopped" on what was seen before.
    if (!known) expect(seenThere('hazel', HERE)).toBe(false)
  })

  it('is asked for a printer opened by a typed address, by the id it said', async () => {
    await connect({ apiUrl: HERE, learnedId: 'hazel' })
    socket.open()
    await vi.advanceTimersByTimeAsync(10)
    expect(seenThere('hazel', HERE)).toBe(true)
  })
})

describe('before the socket goes back to a plain address', () => {
  const typed = { apiUrl: HERE, learnedId: 'hazel' }

  it('a printer opened by a typed address is asked again, and held back only for another one', async () => {
    m.identity.mockResolvedValue({ verdict: 'mismatch', foundId: 'oak', foundName: 'Oak' })
    await expect(askBeforeReconnect(WS, typed)).resolves.toBe('different')
    expect(m.identity).toHaveBeenCalledWith(HERE, ['hazel'], expect.any(Number), undefined)
    m.identity.mockResolvedValue({ verdict: 'refused' })
    await expect(askBeforeReconnect(WS, typed)).resolves.toBe('same')
  })

  it('a saved printer is asked as before', async () => {
    m.still.mockResolvedValue('silent')
    await expect(askBeforeReconnect(WS, printer)).resolves.toBe('silent')
    expect(m.still).toHaveBeenCalledWith(WS, 'hazel', 'Hazel')
  })
})
