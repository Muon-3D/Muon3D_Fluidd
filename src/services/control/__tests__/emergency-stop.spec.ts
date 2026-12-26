import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { RequestExpired } from '@/services/managed-transport/types'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import {
  CANCEL_AFTER_MS, FAIL_AFTER_MS, SOCKET_GRACE_MS,
  dismissStop, emergencyStop, openPrinter, stopName, stopRunning, stopShown, sendStop, stopState, tryStopAgain, useStopRoutes,
  type StopAnswer, type StopTarget, type StopWay
} from '../emergency-stop'
import { followStopWords, NOTHING_SENT_MESSAGE, ONLY_STOP_MESSAGE } from '@/services/print-start/selected'

// KAN-12607: a pressed stop ends as "stopped" on the printer's own word, or as a loud failure. Never in silence.

const socketActions = vi.hoisted(() => ({ printerEmergencyStop: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socketActions }))

const HAZEL = 'http://hazel.local'
const never = () => new Promise<never>(() => { /* no answer */ })

function store (apiUrl = HAZEL) {
  return {
    state: { config: { apiUrl, uiSettings: { general: { confirmOnEstop: false } } }, socket: { stalled: false } },
    getters: { 'config/getDisplayName': 'muon-hazel-1234' }
  }
}

const socket = {
  connection: null as { readyState: number } | null,
  retryNow: vi.fn(),
  replaceIfSilentSince: vi.fn()
}
const way = vi.fn<[AbortSignal], Promise<StopAnswer>>()
const ways = vi.fn<[StopTarget], Array<StopWay['send']>>()
const before = Vue.$socket
let open: string | null
const stopRoutes = () => ({
  connected: () => ({ id: open }),
  pagePrinter: () => undefined,
  whoIsAt: async () => ({ who: 'this' as const }),
  ways: (target: StopTarget) => ways(target).map(send => ({ send }))
})

beforeEach(() => {
  vi.useFakeTimers()
  Vue.$socket = socket as never
  socket.connection = { readyState: 1 }
  socketActions.printerEmergencyStop.mockResolvedValue({ result: 'ok' })
  way.mockResolvedValue('lost')
  open = 'hazel'
  ways.mockReturnValue([way])
  useStopRoutes(stopRoutes())
})

afterEach(async () => {
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 1000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.clearAllMocks()
  vi.useRealTimers()
})

/** The connection drops as socket/onSocketClose sees it: nothing is sent, and the socket's emit answers undefined. */
function drop () {
  socket.connection = null
  socketActions.printerEmergencyStop.mockResolvedValue(undefined)
}

describe('a way that says it is over (KAN-14048)', () => {
  it('is not tried again, though the press lives', async () => {
    drop()
    const send = vi.fn(async (_signal: AbortSignal, report?: { over?: () => void }): Promise<StopAnswer> => {
      report?.over?.()
      return 'lost'
    })
    ways.mockReturnValue([send as never])
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('the words for a script, where the stop left to an address another printer holds (KAN-14047)', () => {
  it('are never "Nothing was sent", though no other way reaches the printer', async () => {
    drop()
    const there = vi.fn(async (_signal: AbortSignal, report?: { sent?: () => void }): Promise<StopAnswer> => {
      report?.sent?.()
      return 'lost'
    })
    const none = vi.fn(async (_signal: AbortSignal, report?: { over?: () => void }): Promise<StopAnswer> => {
      report?.over?.()
      return 'lost'
    })
    useStopRoutes({
      ...stopRoutes(),
      knows: () => true,
      whoIsAt: async () => ({ who: 'other' as const, name: 'Oak', id: 'oak' }),
      ways: () => [{ send: there, address: 'http://192.168.1.20' }, { send: none }]
    } as never)
    const target = openPrinter(store())
    const say = vi.fn()
    sendStop(target)
    followStopWords(target, say)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(['unreached', 'unreachable']).toContain(stopState.why)
    expect(say.mock.calls.map(c => c[0])).not.toContain(NOTHING_SENT_MESSAGE)
    expect(say).toHaveBeenLastCalledWith(ONLY_STOP_MESSAGE)
  })
})

describe('what counts as sent, for the words after a script (KAN-14047)', () => {
  const pressed = async (target: StopTarget | null) => {
    const say = vi.fn()
    sendStop(target)
    followStopWords(target, say)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState.nothingSent).toBe(false)
    expect(say.mock.calls.map(c => c[0])).not.toContain(NOTHING_SENT_MESSAGE)
    expect(say).toHaveBeenLastCalledWith(ONLY_STOP_MESSAGE)
  }

  it('a send by a kept key alone', async () => {
    drop()
    const byKey = vi.fn((_signal: AbortSignal, report?: { sent?: () => void }) => {
      report?.sent?.()
      return never()
    })
    // Only a target with a key beside its own has a way.
    useStopRoutes({ ...stopRoutes(), ways: (t: StopTarget) => t.alsoBy ? [{ send: byKey, also: true }] : [] } as never)
    // A press whose key never answers: it is kept for the next.
    sendStop({ id: null, apiUrl: '', name: 'Hazel', alsoBy: 'oak', store: null })
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    const kept = stopShown()!
    byKey.mockClear()
    // The next has nothing of its own: the kept key's try is the only one that can leave.
    await pressed({ ...kept, alsoBy: undefined })
    expect(byKey).toHaveBeenCalledTimes(1)
  })

  it('the open connection\'s send alone', async () => {
    socketActions.printerEmergencyStop.mockImplementation(never)
    ways.mockReturnValue([])
    await pressed(openPrinter(store()))
    expect(socketActions.printerEmergencyStop).toHaveBeenCalled()
  })
})

describe('the name a stop is said of', () => {
  it('is never the product\'s own: the address\'s name, or none', () => {
    expect(stopName('Muon3D')).toBe('the printer')
    expect(stopName('Muon3D', 'boxwood-367a')).toBe('Boxwood')
    expect(stopName('Boxwood 367a', 'boxwood-367a')).toBe('Boxwood 367a')
  })
})

describe('the three outcomes', () => {
  it('stopped: goes on the open socket in the same tick, and only the printer\'s answer says so', async () => {
    let answer: (value: unknown) => void = () => {}
    socketActions.printerEmergencyStop.mockReturnValue(new Promise(resolve => { answer = resolve }))
    const outcome = sendStop(openPrinter(store()))
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    expect(stopState.phase).toBe('sending')
    expect(stopState.printerName).toBe('Hazel')
    answer({ result: 'ok' })
    await expect(outcome).resolves.toBe('stopped')
    expect(stopState.phase).toBe('stopped')
    // The other ways went in the press itself; nothing is sent again.
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(ways).toHaveBeenCalledOnce()
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
  })

  it('failed: nothing is reachable: not confirmed yet within 2 seconds, then that it did not get there', async () => {
    drop()
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS - 1)
    expect(stopState.phase).toBe('sending')
    await vi.advanceTimersByTimeAsync(1)
    // The ways are still trying: no last word yet.
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await expect(outcome).resolves.toBe('failed')
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable', trying: false })
  })

  it('failed: an open socket that took it and never answered is "not confirmed", not "stopped"', async () => {
    socketActions.printerEmergencyStop.mockReturnValue(never())
    way.mockReturnValue(never())
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
  })

  it('failed: a printer that answers and refuses is said to have refused, and is not asked again that way', async () => {
    drop()
    way.mockResolvedValue('refused')
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    // The socket to it may still come back and take the stop: nothing final is said of the refusal yet.
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    expect(way).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'refused', trying: false })
  })
})

describe('when the socket cannot carry it', () => {
  it('tries every other way at once, together, and the first answer wins', async () => {
    drop()
    const slow = vi.fn<[AbortSignal], Promise<StopAnswer>>().mockReturnValue(never())
    ways.mockReturnValueOnce([slow, way])
    way.mockResolvedValue('stopped')
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(0)
    expect(slow).toHaveBeenCalledOnce()
    expect(way).toHaveBeenCalledOnce()
    await expect(outcome).resolves.toBe('stopped')
    expect(slow.mock.calls[0][0].aborted).toBe(true)
    expect(socket.retryNow).toHaveBeenCalled()
  })

  it('does not wait for a quiet socket: the other ways go beside it at once (KAN-9748)', async () => {
    socketActions.printerEmergencyStop.mockReturnValue(never())
    way.mockResolvedValue('stopped')
    const outcome = sendStop(openPrinter(store()))
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(0)
    expect(way).toHaveBeenCalledOnce()
    await expect(outcome).resolves.toBe('stopped')
  })

  it('a weak link: says it has not arrived, then that it has, when the answer comes late (KAN-9748)', async () => {
    let answer: (value: unknown) => void = () => {}
    socketActions.printerEmergencyStop.mockReturnValue(new Promise(resolve => { answer = resolve }))
    way.mockReturnValue(never())
    sendStop(openPrinter(store()))
    expect(stopState.phase).toBe('sending')
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', trying: true })
    await vi.advanceTimersByTimeAsync(2000)
    answer({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.phase).toBe('stopped')
  })

  it('tries a way that failed again, a few times and no more', async () => {
    drop()
    way.mockResolvedValueOnce('lost').mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('stopped')
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(1000)
    await expect(outcome).resolves.toBe('stopped')
    expect(way).toHaveBeenCalledTimes(3)

    way.mockClear()
    way.mockResolvedValue('lost')
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(way.mock.calls.length).toBeGreaterThan(3)
    expect(way.mock.calls.length).toBeLessThan(9)
  })

  it('goes on the socket that comes back while it is waiting', async () => {
    drop()
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(1000)
    socket.connection = { readyState: 1 }
    socketActions.printerEmergencyStop.mockResolvedValue({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(200)
    await expect(outcome).resolves.toBe('stopped')
    expect(stopState.phase).toBe('stopped')
  })
})

describe('every route at once, and the connection the printer is watched on (KAN-9748)', () => {
  const late = () => {
    let answer: (value: unknown) => void = () => {}
    socketActions.printerEmergencyStop.mockReturnValue(new Promise(resolve => { answer = resolve }))
    return (value: unknown) => answer(value)
  }

  /** The session is over the cloud: the socket shares the connection the copy goes on. */
  const relayed = () => store(MANAGED_API_URL)

  it('two quick presses over the cloud: the socket confirms, and no copy takes the shared connection down', async () => {
    const answers: Array<(value: unknown) => void> = []
    socketActions.printerEmergencyStop.mockImplementation(() => new Promise(resolve => { answers.push(resolve) }))
    const signals: AbortSignal[] = []
    way.mockImplementation(s => { signals.push(s); return never() })
    sendStop(openPrinter(relayed()))
    sendStop(openPrinter(relayed()))
    await vi.advanceTimersByTimeAsync(300)
    answers[0]({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(signals.length).toBeGreaterThanOrEqual(2)
    for (const signal of signals) {
      expect(signal.aborted).toBe(true)
      expect(signal.reason).not.toBeInstanceOf(RequestExpired)
    }
  })

  it('a local socket confirms: the copy on a silent Muon3D connection is ended, so it never lands after a restart', async () => {
    const answer = late()
    let signal: AbortSignal | null = null
    way.mockImplementation(s => { signal = s; return never() })
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(300)
    answer({ result: 'ok' })
    await expect(outcome).resolves.toBe('stopped')
    expect(signal!.reason).toBeInstanceOf(RequestExpired)
  })

  it('another way confirms first over the cloud: the socket has its second, and nothing more is sent meanwhile', async () => {
    const answer = late()
    let signal: AbortSignal | null = null
    const slow = vi.fn<[AbortSignal], Promise<StopAnswer>>().mockImplementation(async s => { signal = s; return 'lost' })
    ways.mockReturnValue([slow, way])
    way.mockResolvedValue('stopped')
    const outcome = sendStop(openPrinter(relayed()))
    await vi.advanceTimersByTimeAsync(0)
    await expect(outcome).resolves.toBe('stopped')
    const sent = slow.mock.calls.length
    await vi.advanceTimersByTimeAsync(500)
    expect(signal!.aborted).toBe(false)
    expect(slow).toHaveBeenCalledTimes(sent)
    answer({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(SOCKET_GRACE_MS)
    expect(signal!.reason).not.toBeInstanceOf(RequestExpired)
  })

  it('another way confirms: the socket has about a second before it is let go of', async () => {
    const answer = late()
    way.mockResolvedValue('stopped')
    const outcome = sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(0)
    await expect(outcome).resolves.toBe('stopped')
    await vi.advanceTimersByTimeAsync(500)
    expect(socket.replaceIfSilentSince).not.toHaveBeenCalled()
    answer({ result: 'ok' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(socket.replaceIfSilentSince).not.toHaveBeenCalled()
  })

  it('another way confirms and the socket stays silent: it is let go of after that second', async () => {
    late()
    way.mockResolvedValue('stopped')
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(SOCKET_GRACE_MS + 10)
    expect(socket.replaceIfSilentSince).toHaveBeenCalledOnce()
  })
})

describe('never late', () => {
  it('is cancelled a few seconds after the press: a printer that comes back later is not stopped', async () => {
    drop()
    let signal: AbortSignal | null = null
    way.mockImplementation(s => { signal = s; return never() })
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(signal!.aborted).toBe(true)
    expect(signal!.reason).toBeInstanceOf(RequestExpired)
    const sent = socketActions.printerEmergencyStop.mock.calls.length
    socket.connection = { readyState: 1 }
    await vi.advanceTimersByTimeAsync(60_000)
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledTimes(sent)
    expect(way).toHaveBeenCalledOnce()
  })

  it('lets go of a connection that took the stop and has been silent since', async () => {
    const pressedAt = Date.now()
    socketActions.printerEmergencyStop.mockReturnValue(never())
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(socket.replaceIfSilentSince).toHaveBeenCalledOnce()
    expect(socket.replaceIfSilentSince).toHaveBeenCalledWith(pressedAt)
  })

  it('a stop confirmed after the failure was shown is said to have worked', async () => {
    drop()
    let answer: (value: StopAnswer) => void = () => {}
    way.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS + 500)
    expect(stopState.phase).toBe('failed')
    answer('stopped')
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.phase).toBe('stopped')
  })

  it('a failure that was read and closed does not come back when the press is given up on', async () => {
    drop()
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    dismissStop()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('idle')
  })
})

describe('no question (Jack, 21 December)', () => {
  it('a value an older Control saved is ignored: the press sends at once', async () => {
    const s = store()
    Object.assign(s.state.config, { uiSettings: { general: { confirmOnEstop: true } } })
    const $confirm = vi.fn()
    const outcome = emergencyStop({ $store: s, $confirm } as never)
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    await expect(outcome).resolves.toBe('stopped')
    expect($confirm).not.toHaveBeenCalled()
  })
})

describe('pressing again', () => {
  it('never waits for the first press', async () => {
    socketActions.printerEmergencyStop.mockReturnValue(never())
    sendStop(openPrinter(store()))
    sendStop(openPrinter(store()))
    expect(socketActions.printerEmergencyStop).toHaveBeenCalledTimes(2)
  })

  it('one answer settles every press for that printer, so no straggler is sent after a restart', async () => {
    socketActions.printerEmergencyStop.mockReturnValueOnce(never())
    const first = sendStop(openPrinter(store()))
    const second = sendStop(openPrinter(store()))
    await expect(second).resolves.toBe('stopped')
    await expect(first).resolves.toBe('stopped')
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    // Each press started its ways at once.
    expect(ways).toHaveBeenCalledTimes(2)
    expect(stopState.phase).toBe('stopped')
  })

  it('Try again sends at once, without asking', async () => {
    drop()
    sendStop(openPrinter(store()))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    way.mockResolvedValue('stopped')
    const again = tryStopAgain()
    expect(stopState.phase).toBe('sending')
    await expect(again).resolves.toBe('stopped')
  })

  it('Try again sends also where damaged saved data left an id that is no text', async () => {
    open = null
    drop()
    const target = { id: 5 as unknown as string, apiUrl: HAZEL, name: 'Hazel', store: store() }
    sendStop(target)
    stopState.alsoSent = 'oak'
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    way.mockClear()
    way.mockResolvedValue('stopped')
    const again = tryStopAgain()
    expect(stopState.alsoSent).toBe('oak')
    await expect(again).resolves.toBe('stopped')
    expect(way).toHaveBeenCalled()
  })

  it('with such an id the notice is kept up to its last words, whichever they are', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    open = null
    drop()
    sendStop({ id: 5 as unknown as string, apiUrl: HAZEL, name: 'Hazel', store: store() })
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable', trying: false })
    way.mockResolvedValue('stopped')
    await expect(tryStopAgain()).resolves.toBe('stopped')
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

describe('the three sentences of a failed stop', () => {
  const target = { id: 'p1', apiUrl: '', name: 'Elm', store: null }
  const only = (send: StopWay['send']) => useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => null, whoIsAt: async () => ({ who: 'this' as const }), ways: () => [{ send }] })

  it('did NOT reach: only when nothing was ever sent', async () => {
    only(async () => 'lost')
    sendStop(target)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable' })
  })

  it('NOT confirmed: once it was sent and nothing came back, also when it left only after the notice', async () => {
    only(async (_signal, report) => { report!.sent(); return new Promise(() => {}) })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })

    only(async (_signal, report) => { setTimeout(report!.sent, FAIL_AFTER_MS + 500); return new Promise(() => {}) })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState.why).toBe('unconfirmed')
    await vi.advanceTimersByTimeAsync(500)
    expect(stopState.why).toBe('unconfirmed')
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  })

  it('did not take the stop: said only once the way still trying has ended too', async () => {
    only(async (_signal, report) => { report!.sent(); report!.refused(); return new Promise(() => {}) })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(50)
    expect(stopState.phase).toBe('sending')
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'refused', trying: false })
  })

  it.each(['refused', 'error'] as const)('another printer at its old address answering "%s" is not this one refusing', async answer => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => null, whoIsAt: async () => ({ who: 'other' as const, name: 'Oak' }), ways: () => [{ address: HAZEL, send: async (_signal, report) => { report!.sent(); return answer } }] })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable' })
  })

  it('a send to another printer\'s address does not hide one that may have reached this one', async () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => null, whoIsAt: async () => ({ who: 'other' as const, name: 'Oak' }), ways: () => [{ address: HAZEL, send: async (_signal, report) => { report!.sent(); return 'error' as const } }, { send: (_signal, report) => { report!.sent(); return new Promise<StopAnswer>(() => {}) } }] })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
  })

  it('a notice that was closed stays closed, whatever is still on its way', async () => {
    only(async (_signal, report) => { report!.sent(); report!.refused(); setTimeout(report!.refused, 100); return new Promise(() => {}) })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(50)
    dismissStop()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('idle')
  })

  it('a 5xx is not the printer refusing: NOT confirmed', async () => {
    only(async (_signal, report) => { report!.sent(); return 'error' })
    sendStop(target)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
  })

  it('one way refusing while another send is unanswered is NOT confirmed, in either order', async () => {
    const refusing: StopWay['send'] = async (_signal, report) => { report!.sent(); return 'refused' }
    const silent: StopWay['send'] = (_signal, report) => { report!.sent(); return new Promise<StopAnswer>(() => {}) }
    const late: StopWay['send'] = (_signal, report) => { setTimeout(report!.sent, 100); return new Promise<StopAnswer>(() => {}) }
    for (const sends of [[refusing, silent], [silent, refusing], [refusing, late]]) {
      useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => null, whoIsAt: async () => ({ who: 'this' as const }), ways: () => sends.map(send => ({ send })) })
      sendStop(target)
      await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
      await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
      expect(stopState.why).toBe('unconfirmed')
    }
  })
})

describe('whether a stop is still on its way', () => {
  const target = (name: string): StopTarget => ({ id: name.toLowerCase(), apiUrl: '', name, store: null })

  it("a second printer's stop is confirmed first: the first one's still counts, until it ends", async () => {
    socket.connection = null
    ways.mockImplementation(pressed => pressed.id === 'oak' ? [never] : [async () => 'stopped'])
    expect(stopRunning()).toBe(false)
    const presses = [sendStop(target('Oak')), sendStop(target('Hazel'))]
    await vi.advanceTimersByTimeAsync(500)
    // The notice is about the last press only.
    expect(stopState).toMatchObject({ phase: 'stopped', trying: false, printerName: 'Hazel' })
    expect(stopRunning()).toBe(true)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopRunning()).toBe(false)
    expect(await Promise.all(presses)).toEqual(['failed', 'stopped'])
  })

  it('a notice put away does not end the stop it was about', async () => {
    socket.connection = null
    ways.mockReturnValue([never])
    const press = sendStop(target('Oak'))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    dismissStop()
    expect(stopRunning()).toBe(true)
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(stopRunning()).toBe(false)
    expect(await press).toBe('failed')
  })
})
