import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  CANCEL_AFTER_MS, askWhoTheSocketIs, dismissStop, openPrinter, sendStop, stopState, useStopRoutes,
  type StopRoutes, type StopWay
} from '../emergency-stop'

// A stop is confirmed only by the printer that was asked: from its address in this press, or over a socket that said
// who it is when it opened.

const socketActions = vi.hoisted(() => ({ printerEmergencyStop: vi.fn(), serverMuonIdentity: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socketActions }))

const HAZEL = 'http://192.0.2.7'
type Who = Awaited<ReturnType<StopRoutes['whoIsAt']>>
const store = {
  state: { config: { apiUrl: HAZEL }, socket: { stalled: false } },
  getters: { 'config/getDisplayName': 'muon-hazel-1234' }
}
const socket = { connection: null as { readyState: number } | null, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() }
const before = Vue.$socket
const other = vi.fn<[AbortSignal], Promise<'stopped' | 'lost'>>()
const whoIsAt = vi.fn<[], Promise<Who>>()
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const press = () => sendStop(openPrinter(store))
const connect = async (says?: string) => {
  socket.connection = { readyState: 1 }
  socketActions.serverMuonIdentity.mockResolvedValue(says ? { endpoint_id: says } : undefined)
  askWhoTheSocketIs()
  await run(0)
}
/** A way by the printer's own key, which takes the stop and never answers. */
const byKey: StopWay = { send: signal => other(signal) }

beforeEach(() => {
  vi.useFakeTimers()
  Vue.$socket = socket as never
  socket.connection = { readyState: 1 }
  socketActions.printerEmergencyStop.mockResolvedValue({ result: 'ok' })
  other.mockReturnValue(new Promise(() => {}))
  whoIsAt.mockResolvedValue({ who: 'unknown' })
  useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => undefined, whoIsAt, ways: () => [byKey] })
})

afterEach(async () => {
  await run(CANCEL_AFTER_MS + 1000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('what counts as confirmed', () => {
  it.each([
    ['says nothing, or is locked', () => Promise.resolve<Who>({ who: 'unknown' })],
    ['is slow', () => new Promise<Who>(resolve => setTimeout(() => resolve({ who: 'unknown' }), 1500))]
  ])('not confirmed when the address %s, and the other ways go on', async (_, answer) => {
    whoIsAt.mockImplementation(answer)
    press()
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 100; i++) { await run(100); phases.add(stopState.phase) }
    expect(phases).not.toContain('stopped')
    expect(other).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: '192.0.2.7' })
  })

  it('not confirmed when another printer has the address', async () => {
    whoIsAt.mockResolvedValue({ who: 'other', name: 'oak' })
    press()
    await run(100)
    expect(other).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
  })

  it('stopped when the address says it is this printer in this press', async () => {
    whoIsAt.mockResolvedValue({ who: 'this' })
    const outcome = press()
    await expect(outcome).resolves.toBe('stopped')
    expect(stopState.phase).toBe('stopped')
  })

  it('stopped when another way confirms later in the press', async () => {
    other.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('stopped'), 3000)))
    press()
    await run(100)
    expect(stopState.why).toBe('unproven')
    await run(3000)
    expect(stopState.phase).toBe('stopped')
  })

  it('stopped at once over a socket that said it is this printer, also when the address will not say', async () => {
    await connect('HAZEL')
    const outcome = press()
    await expect(outcome).resolves.toBe('stopped')
    expect(stopState.phase).toBe('stopped')
  })

  it('a new connection has to say it again: another device there is never "stopped"', async () => {
    await connect('hazel')
    await connect('oak')
    whoIsAt.mockResolvedValue({ who: 'this' })
    press()
    await run(1000)
    expect(stopState.phase).not.toBe('stopped')

    await connect()
    whoIsAt.mockResolvedValue({ who: 'unknown' })
    press()
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a printer that cannot say who it is still gets the stop', async () => {
    await connect()
    press()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})
