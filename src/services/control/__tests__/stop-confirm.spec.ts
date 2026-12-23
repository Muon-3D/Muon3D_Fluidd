import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  CANCEL_AFTER_MS, askWhoTheSocketIs, dismissStop, forgetSocket, openPrinter, sendStop, stopState, useStopRoutes,
  type StopRoutes, type StopWay
} from '../emergency-stop'
import { noteOpenStarted } from '@/services/printer-pages/generation'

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

  it('a saved printer, first connection to an address where the device cannot say: not confirmed, and the others go on', async () => {
    await connect()
    press()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    await run(1500)
    expect(byKey).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', printerName: 'Hazel', sentTo: at.slice(7) })
  })

  it('waits for a socket that has not said yet, so a press right after it opens is not a false alarm', async () => {
    socketActions.serverMuonIdentity.mockReturnValue(new Promise(resolve => setTimeout(() => resolve({ endpoint_id: 'hazel' }), 800)))
    askWhoTheSocketIs(at)
    press()
    const phases = new Set<string>()
    for (let i = 0; i < 20; i++) { await run(50); phases.add(stopState.phase) }
    expect([...phases]).toEqual(['sending', 'stopped'])
  })

  it('asks again when the question was refused before the sign-in, at the latest when a stop needs it', async () => {
    await connect()
    socketActions.serverMuonIdentity.mockResolvedValue({ endpoint_id: 'hazel' })
    await expect(press()).resolves.toBe('stopped')
    // Opened again, refused while the sign-in was renewed, then answered.
    forgetSocket()
    await connect()
    socketActions.serverMuonIdentity.mockResolvedValue({ endpoint_id: 'hazel' })
    await expect(press()).resolves.toBe('stopped')
  })

  it('asks after every identified connection, and forgets when the socket closes', async () => {
    await connect('hazel')
    forgetSocket()
    socketActions.serverMuonIdentity.mockResolvedValue(undefined)
    press()
    await run(1500)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    socketActions.serverMuonIdentity.mockClear()
    const actions = (await import('@/store/socket/actions')).actions as unknown as Record<string, (context: unknown, payload: unknown) => void>
    actions.onConnectionId({ commit: vi.fn(), rootState: { config: { apiUrl: at } } }, { connection_id: 1 })
    expect(socketActions.serverMuonIdentity).toHaveBeenCalledOnce()
  })

  it('a printer opened anew is not held to what the address said before', async () => {
    id = null
    await connect('hazel')
    noteOpenStarted()
    await connect('oak')
    await expect(press()).resolves.toBe('stopped')
  })

  it('with no id of its own, a cut socket is stopped at the address that says what the socket said', async () => {
    id = null
    await connect('hazel')
    noSocket()
    whoIsAt.mockResolvedValue({ who: 'this' })
    await expect(press()).resolves.toBe('stopped')
    expect(whoIsAt).toHaveBeenCalledWith(at, 'hazel')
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
