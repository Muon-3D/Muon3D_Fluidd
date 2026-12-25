import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  CANCEL_AFTER_MS, FAIL_AFTER_MS, askWhoTheSocketIs, dismissStop, forgetSocket, openPrinter, sendStop, stopState, tryStopAgain, useStopRoutes,
  type StopRoutes, type StopWay
} from '../emergency-stop'
import { noteOpenStarted } from '@/services/printer-pages/generation'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'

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
const socket = { connection: null as { readyState: number } | null, retryNow: vi.fn(), replaceIfSilentSince: vi.fn(), close: vi.fn() }
const before = Vue.$socket
const byKey = vi.fn<[AbortSignal], Promise<'stopped' | 'lost'>>()
const atAddress = vi.fn<[AbortSignal], Promise<'stopped' | 'lost'>>()
const whoIsAt = vi.fn<[], Promise<Who>>()
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const press = () => sendStop(openPrinter(store))
/** The socket opens, or opens again, and says `says`, or cannot say. */
const connect = async (says?: string, connection = { readyState: 1 }) => {
  socket.connection = connection
  // As socket/onSocketOpen does on every open.
  forgetSocket()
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

  it('with no id of its own, a cut socket is never "Stopped" by what an earlier one said at the address', async () => {
    id = null
    await connect('hazel')
    noSocket()
    whoIsAt.mockResolvedValue({ who: 'this' })
    press()
    await run(100)
    expect(atAddress).toHaveBeenCalled()
    expect(whoIsAt).toHaveBeenCalledWith(at, 'hazel')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('stopped on a page with no id of its own, as the page a printer serves itself', async () => {
    id = null
    await connect()
    await expect(press()).resolves.toBe('stopped')
    await connect('hazel')
    await expect(press()).resolves.toBe('stopped')
  })

  it('a socket that said it is another printer is what the page shows: it gets the stop with every other way, and is never "Stopped"', async () => {
    await connect('oak')
    press()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    await run(100)
    expect(socket.close).not.toHaveBeenCalled()
    expect(byKey).toHaveBeenCalled()
    expect(atAddress).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, socketOther: false })
  })

  it('ends as stopped, with the other one noted, when a way by its own key confirms after the socket named another', async () => {
    await connect('oak')
    byKey.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('stopped'), 3000)))
    press()
    await run(100)
    expect(stopState.phase).not.toBe('stopped')
    await run(3000)
    expect(stopState).toMatchObject({ phase: 'stopped', otherPrinter: 'oak', newIdentity: false, printerName: 'Hazel' })
  })

  it('not "stopped" once another printer answers at the address the page was opened at', async () => {
    id = null
    await connect('hazel')
    await connect('oak')
    press()
    await run(100)
    // Only what was seen earlier differs, and no such printer is saved: not confirmed, and no more is made of it.
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null })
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

/** The stop over the socket is answered after `ms`, as over a real network: the other ways have gone by then. */
const answersAfter = (ms: number) => socketActions.printerEmergencyStop.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ result: 'ok' }), ms)))
/** The socket is asked now, and says `says` after `ms`. */
const saysAfter = (ms: number, says?: string) => {
  socketActions.serverMuonIdentity.mockReturnValue(new Promise(resolve => setTimeout(() => resolve(says ? { endpoint_id: says, name: says } : undefined), ms)))
  askWhoTheSocketIs(at)
}
const phasesFor = async (ms: number) => {
  const phases = new Set<string>()
  for (let i = 0; i < ms / 10; i++) { await run(10); phases.add(stopState.phase) }
  return [...phases]
}

describe('no false alarm while the socket may still confirm', () => {
  it('the address answers first and names nobody, and the socket says who it is a moment later', async () => {
    answersAfter(30)
    saysAfter(800, 'hazel')
    press()
    expect(await phasesFor(1000)).toEqual(['sending', 'stopped'])
    expect(byKey).toHaveBeenCalled()
  })

  it('a page with no id: the address answers before the socket does', async () => {
    id = null
    answersAfter(30)
    press()
    expect(await phasesFor(200)).toEqual(['sending', 'stopped'])
  })

  it('a socket that stays silent is waited for no longer than the notice is', async () => {
    await connect('hazel')
    socketActions.printerEmergencyStop.mockReturnValue(new Promise(() => {}))
    press()
    await run(FAIL_AFTER_MS)
    expect(byKey).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: at.slice(7) })
  })

  it('a socket that closes without answering is not waited for', async () => {
    socketActions.printerEmergencyStop.mockImplementation(() => new Promise(resolve => setTimeout(() => { noSocket(); resolve(undefined) }, 300)))
    press()
    await run(200)
    expect(stopState.phase).toBe('sending')
    await run(200)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})

describe('the socket\'s own word, later in the press', () => {
  it('says who it is after it was said to be not confirmed: stopped', async () => {
    answersAfter(30)
    saysAfter(4000, 'hazel')
    press()
    await run(1600)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    await run(2500)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
  })

  it('refused before the sign-in, then asked again after it on the same connection: stopped', async () => {
    answersAfter(30)
    await connect()
    press()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    socketActions.serverMuonIdentity.mockResolvedValue({ endpoint_id: 'hazel' })
    askWhoTheSocketIs(at)
    await run(0)
    expect(stopState.phase).toBe('stopped')
  })

  it('says it is another printer: told, though the wait was over', async () => {
    answersAfter(30)
    saysAfter(3000, 'oak')
    press()
    await run(3100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', otherPrinter: 'oak' })
  })

  it('what it says after it was opened again does not explain an answer from before', async () => {
    const connection = { readyState: 1 }
    answersAfter(30)
    await connect(undefined, connection)
    press()
    await run(100)
    answersAfter(60_000)
    await connect('hazel', connection)
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a new question ends what the socket said before, whatever becomes of it', async () => {
    await connect('hazel')
    socketActions.serverMuonIdentity.mockResolvedValue(undefined)
    askWhoTheSocketIs(at)
    await run(0)
    press()
    await run(100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})

describe('nothing is sent while it is asked who answered, nor after', () => {
  it('a way that failed waits for the socket\'s word, and is not sent again once that confirms', async () => {
    byKey.mockResolvedValue('lost')
    answersAfter(30)
    saysAfter(1200, 'hazel')
    press()
    await run(1100)
    expect(atAddress).toHaveBeenCalledOnce()
    expect(byKey).toHaveBeenCalledOnce()
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
    expect(atAddress).toHaveBeenCalledOnce()
    expect(byKey).toHaveBeenCalledOnce()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
  })

  it('goes on once nobody could say, and is not held up by the same address again', async () => {
    byKey.mockResolvedValue('lost')
    whoIsAt.mockImplementation(() => new Promise<Who>(resolve => setTimeout(() => resolve({ who: 'unknown' }), 1500)))
    noSocket()
    press()
    await run(1400)
    expect(byKey).toHaveBeenCalledOnce()
    await run(CANCEL_AFTER_MS - 1400)
    // At 0, then when the question ended, then 600, 1200 and 1200 ms after one another: as often as with no address at all.
    expect(byKey.mock.calls.length).toBeGreaterThanOrEqual(5)
  })

  it('one proof settles every press for the printer, and none of them sends again', async () => {
    byKey.mockResolvedValue('lost')
    answersAfter(30)
    saysAfter(500, 'hazel')
    const first = press()
    const second = press()
    await run(600)
    await expect(first).resolves.toBe('stopped')
    await expect(second).resolves.toBe('stopped')
    const sent = atAddress.mock.calls.length + byKey.mock.calls.length + socketActions.printerEmergencyStop.mock.calls.length
    await run(CANCEL_AFTER_MS)
    expect(atAddress.mock.calls.length + byKey.mock.calls.length + socketActions.printerEmergencyStop.mock.calls.length).toBe(sent)
  })
})

describe('a page with no id, and another printer at its address', () => {
  it('that is not saved here: the stop keeps going there, not confirmed; Try again sends again', async () => {
    id = null
    await connect('hazel')
    await connect('oak')
    whoIsAt.mockImplementation(() => new Promise<Who>(resolve => setTimeout(() => resolve({ who: 'other', name: 'oak' }), 20)))
    answersAfter(30)
    // The address is all there is without an id.
    useStopRoutes({ connected: () => ({ id }), pagePrinter: () => undefined, whoIsAt, ways: () => [{ send: atAddress, address: at }] })
    press()
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null })
    const sends = atAddress.mock.calls.length
    expect(sends).toBeGreaterThan(1)
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    tryStopAgain()
    await run(CANCEL_AFTER_MS)
    expect(atAddress.mock.calls.length).toBeGreaterThan(sends)
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledTimes(2)
  })
})

describe('Try again on the connection is not another printer', () => {
  it.each([['a waiting socket', true], ['a socket that has stopped trying', false]])('with no id, known once, %s tried again, open at the press and unable to say who it is: stopped', async (_, retryPending) => {
    const { default: Reconnect } = await import('@/mixins/reconnect')
    const methods = (Reconnect as unknown as { options: { methods: Record<string, (this: unknown) => Promise<void>> } }).options.methods
    id = null
    await connect('hazel')
    noSocket()
    const retryNow = vi.fn()
    const page = {
      activeInstance: { name: '', apiUrl: at, socketUrl: '', active: true },
      viaCloud: false,
      $socket: { retryPending, retryNow, connect: vi.fn() },
      $store: { state: { config: { apiUrl: at, hostConfig: {} } } },
      reconnect: () => methods.reconnect.call(page).catch(() => {})
    }
    methods.tryNow.call(page)
    await run(0)
    expect(retryNow).toHaveBeenCalledTimes(retryPending ? 1 : 0)
    await connect()
    press()
    await run(100)
    // Open at the press, so its answer is the proof, though it cannot say who it is.
    expect(stopState.phase).toBe('stopped')
  })
})

describe('over a managed connection', () => {
  beforeEach(() => {
    store.state.config.apiUrl = MANAGED_API_URL
    useStopRoutes({ connected: () => ({ id }), pagePrinter: () => undefined, whoIsAt, ways: () => [{ send: byKey }] })
  })

  it('its key names the printer: stopped, also where it cannot say who it is', async () => {
    await connect()
    await expect(press()).resolves.toBe('stopped')
  })

  it('that says it is another printer gets nothing over it, and a way by its own key still confirms', async () => {
    await connect('oak')
    byKey.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('stopped'), 500)))
    press()
    await run(100)
    expect(socketActions.printerEmergencyStop).not.toHaveBeenCalled()
    expect(socket.close).toHaveBeenCalled()
    await run(500)
    expect(stopState.phase).toBe('stopped')
  })
})

it('an answer that is an error is never "did not reach the printer"', async () => {
  noSocket()
  useStopRoutes({ connected: () => ({ id }), pagePrinter: () => undefined, whoIsAt, ways: () => [{ send: async () => 'error' as const }] })
  press()
  await run(FAIL_AFTER_MS)
  expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
})

describe('another press that was confirmed, at the same address (KAN-13850)', () => {
  it.each([
    ['no id', {}],
    ['an id learned during the press', { lateId: () => 'oak' }]
  ])('by another printer\'s own key does not settle a press with %s', async (_, more) => {
    noSocket()
    atAddress.mockResolvedValue('lost')
    let answer!: (said: 'stopped') => void
    byKey.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
    const first = sendStop({ id: 'hazel', apiUrl: at, name: 'Hazel', store: null })
    const second = sendStop({ id: null, apiUrl: at, name: 'Garage', store: null, ...more })
    answer('stopped')
    await run(10)
    await expect(first).resolves.toBe('stopped')
    await run(CANCEL_AFTER_MS)
    await expect(second).resolves.toBe('failed')
  })
})

describe('an id heard at the address counts only for the press whose printer it can be (KAN-13850)', () => {
  const took = (ms: number) => () => new Promise<{ result: string }>(resolve => setTimeout(() => resolve({ result: 'ok' }), ms))

  it('not for a page printer with a learned id, when the connection there is another one', async () => {
    atAddress.mockReturnValue(new Promise(() => {}))
    whoIsAt.mockResolvedValue({ who: 'other', id: 'oak', name: 'oak' } as Who)
    await connect('oak')
    socketActions.printerEmergencyStop.mockImplementation(took(100))
    const page = sendStop({ id: 'tin', learned: true, apiUrl: at, name: 'Tin', store })
    const card = sendStop({ id: null, apiUrl: at, name: 'Garage', store })
    await run(200)
    await expect(card).resolves.toBe('stopped')
    await run(CANCEL_AFTER_MS)
    await expect(page).resolves.toBe('failed')
  })

  it('not one the person said this entry is not', async () => {
    id = null
    atAddress.mockResolvedValue('lost')
    socketActions.printerEmergencyStop.mockImplementationOnce(took(50)).mockImplementationOnce(took(100))
    const said = sendStop({ id: null, apiUrl: at, name: 'Garage', notSame: ['oak'], store })
    const other = sendStop({ id: null, apiUrl: at, name: 'Shed', store })
    // The connection open at both presses says who it is before either has its answer.
    await connect('oak', socket.connection as { readyState: number })
    await run(200)
    await expect(other).resolves.toBe('stopped')
    await run(CANCEL_AFTER_MS)
    await expect(said).resolves.toBe('failed')
  })
})
