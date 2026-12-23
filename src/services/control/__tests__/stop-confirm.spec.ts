import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  CANCEL_AFTER_MS, askWhoTheSocketIs, dismissStop, openPrinter, sendStop, stopState, useStopRoutes,
  type StopRoutes, type StopWay
} from '../emergency-stop'

// When a stop counts as confirmed: the living socket's own answer, unless it says it is another printer or can no longer
// say who it is; from an address, only once the address says in that press which printer it is.

const socketActions = vi.hoisted(() => ({ printerEmergencyStop: vi.fn(), serverMuonIdentity: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socketActions }))

type Who = Awaited<ReturnType<StopRoutes['whoIsAt']>>
// Each test has an address of its own: what was learned about one does not carry over.
let n = 10
let at = ''
let id: string | null = 'hazel'
const store = {
  state: { config: { apiUrl: '' }, socket: { stalled: false } },
  getters: { 'config/getDisplayName': 'muon-hazel-1234' }
}
const socket = { connection: null as { readyState: number } | null, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() }
const before = Vue.$socket
const byKey = vi.fn<[AbortSignal], Promise<'stopped' | 'lost'>>()
const atAddress = vi.fn<[AbortSignal], Promise<'stopped' | 'lost'>>()
const whoIsAt = vi.fn<[], Promise<Who>>()
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const press = () => sendStop(openPrinter(store))
/** The socket opens, or opens again, and says `says`, or cannot say. */
const connect = async (says?: string, connection = { readyState: 1 }) => {
  socket.connection = connection
  socketActions.serverMuonIdentity.mockResolvedValue(says ? { endpoint_id: says, name: says } : undefined)
  askWhoTheSocketIs(at)
  await run(0)
}
const noSocket = () => { socket.connection = null }

beforeEach(() => {
  vi.useFakeTimers()
  at = `http://192.0.2.${n++}`
  id = 'hazel'
  store.state.config.apiUrl = at
  Vue.$socket = socket as never
  socket.connection = { readyState: 1 }
  socketActions.printerEmergencyStop.mockImplementation(async () => socket.connection ? { result: 'ok' } : undefined)
  byKey.mockReturnValue(new Promise(() => {}))
  atAddress.mockResolvedValue('stopped')
  whoIsAt.mockResolvedValue({ who: 'unknown' })
  const ways = (): StopWay[] => [{ send: atAddress, address: at }, { send: byKey }]
  useStopRoutes({ connected: () => ({ id }), pagePrinter: () => undefined, whoIsAt, ways })
})

afterEach(async () => {
  await run(CANCEL_AFTER_MS + 1000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('from an address, with no living socket', () => {
  it.each([
    ['says nothing, or is locked', () => Promise.resolve<Who>({ who: 'unknown' })],
    ['is slow', () => new Promise<Who>(resolve => setTimeout(() => resolve({ who: 'unknown' }), 1500))]
  ])('not confirmed when the address %s, and the other ways go on', async (_, answer) => {
    noSocket()
    whoIsAt.mockImplementation(answer)
    press()
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 100; i++) { await run(100); phases.add(stopState.phase) }
    expect(phases).not.toContain('stopped')
    expect(byKey).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: at.slice(7) })
  })

  it('not confirmed when another printer has the address', async () => {
    noSocket()
    whoIsAt.mockResolvedValue({ who: 'other', name: 'oak' })
    press()
    await run(100)
    expect(byKey).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
  })

  it('stopped when the address says it is this printer in this press, at once or later', async () => {
    noSocket()
    whoIsAt.mockResolvedValueOnce({ who: 'unknown' }).mockResolvedValue({ who: 'this' })
    press()
    await run(1000)
    expect(stopState.phase).toBe('stopped')
  })

  it('stopped when a way by its own key confirms later in the press', async () => {
    noSocket()
    byKey.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('stopped'), 3000)))
    press()
    await run(100)
    expect(stopState.why).toBe('unproven')
    await run(3000)
    expect(stopState.phase).toBe('stopped')
  })
})

describe('over the living socket', () => {
  it('stopped at once when it said it is this printer', async () => {
    await connect('HAZEL')
    whoIsAt.mockReturnValue(new Promise(() => {}))
    await expect(press()).resolves.toBe('stopped')
  })

  it('stopped for a printer that cannot say who it is, without waiting for an address that says nothing', async () => {
    await connect()
    whoIsAt.mockReturnValue(new Promise(() => {}))
    const outcome = press()
    await run(0)
    expect(stopState.phase).toBe('stopped')
    await expect(outcome).resolves.toBe('stopped')
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
  })

  it('a saved printer, first connection to an address where the device cannot say: its answer counts', async () => {
    // The page shows that device under the saved name. Nothing has said it is another one.
    await connect()
    await expect(press()).resolves.toBe('stopped')
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
  })

  it('stopped on a page with no id of its own, as the page a printer serves itself', async () => {
    id = null
    await connect()
    await expect(press()).resolves.toBe('stopped')
    await connect('hazel')
    await expect(press()).resolves.toBe('stopped')
  })

  it('a socket that said it is another printer is told, and the other ways go on', async () => {
    await connect('oak')
    press()
    await run(100)
    expect(byKey).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', sentTo: at.slice(7), otherPrinter: 'oak' })
  })

  it('ends as stopped, with the other one noted, when a way by its own key confirms after the socket named another', async () => {
    await connect('oak')
    byKey.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('stopped'), 3000)))
    press()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
    await run(3000)
    expect(stopState).toMatchObject({ phase: 'stopped', otherPrinter: 'oak', printerName: 'Hazel' })
  })

  it('not "stopped" once another printer answers at the address the page was opened at', async () => {
    id = null
    await connect('hazel')
    await connect('oak')
    press()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
  })

  it.each([['a new connection', false], ['the same connection opened again', true]])('%s that cannot say who it is, after it was known, is not confirmed', async (_, same) => {
    const connection = { readyState: 1 }
    await connect('hazel', connection)
    await connect(undefined, same ? connection : { readyState: 1 })
    press()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})
