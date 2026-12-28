import Vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendStop, stopState, tryStopAgain, useStopRoutes, type StopRoutes, type StopTarget } from '../emergency-stop'
import { knownThere, noteAnotherThere, noteSeen, seenThere, useAliases } from '../connection-proof'

// KAN-13215: "stopped" is said only of a printer shown to be the one meant.

const socket = vi.hoisted(() => ({ stop: vi.fn(), said: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: socket.stop, serverMuonIdentity: socket.said } }))

const HERE = 'http://hazel.local'
const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: 'hazel', apiUrl: HERE, name: 'Hazel', store: null, ...over })

let who: 'this' | 'unknown' | 'other'
const sent = vi.fn()
const routes = (): StopRoutes => ({
  connected: () => ({ id: 'hazel' }),
  pagePrinter: () => undefined,
  ways: t => t.moved ? [] : [{ address: t.apiUrl, send: async () => { sent(); return 'stopped' } }],
  whoIsAt: async () => who === 'other' ? { who: 'other', name: 'Oak' } : { who }
})

beforeEach(() => {
  who = 'this'
  useStopRoutes(routes())
})
afterEach(() => {
  useStopRoutes(null)
  delete (Vue as any).$socket
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('an id that is no text, from damaged saved data, is compared as text', () => {
  const there = 'http://rowan.local'
  noteSeen(5 as never, there)
  expect(knownThere(there)).toBe('5')
  expect(seenThere(5 as never, there)).toBe(true)
  noteAnotherThere(there)
  expect(seenThere(5 as never, there)).toBe(false)
})

describe('what counts as stopped', () => {
  it('an answer from an address whose printer says it is this one', async () => {
    await expect(sendStop(target())).resolves.toBe('stopped')
  })

  it.each([['the address cannot say who it is', 'hazel'], ['no id is held for it', null], ['the id held is empty', '']])('not when %s: not confirmed, and the address is said', async (_case, id) => {
    vi.useFakeTimers()
    who = 'unknown'
    const outcome = sendStop(target({ id }))
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toHaveBeenCalled()
    expect(stopState.phase).toBe('failed')
    expect(stopState.why).toBe('unproven')
    expect(stopState.sentTo).toBe('hazel.local')
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(outcome).resolves.toBe('failed')
  })
})

describe('an address where another printer has answered', () => {
  it('gets nothing more in that press, and is sent to again by the next one', async () => {
    vi.useFakeTimers()
    who = 'other'
    const first = sendStop(target())
    await vi.advanceTimersByTimeAsync(10_000)
    await first
    expect(sent).toHaveBeenCalledOnce()
    sent.mockClear()
    who = 'this'
    await expect(sendStop(target())).resolves.toBe('stopped')
    expect(sent).toHaveBeenCalledOnce()
  })
})

describe('pressed before the id is known', () => {
  const later = () => {
    let id: string | null = null
    setTimeout(() => { id = 'hazel' }, 800)
    return target({ id: null, lateId: () => id })
  }

  it('the stop goes at once, and an id that only came during the press proves nothing: never "Stopped" by the address\'s word', async () => {
    vi.useFakeTimers()
    const outcome = sendStop(later())
    await vi.advanceTimersByTimeAsync(1)
    expect(sent).toHaveBeenCalledOnce()
    expect(stopState.why).toBe('unproven')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    await expect(outcome).resolves.toBe('failed')
  })

  it.each([
    ['heard before the press', { heard: true as const }],
    ['there to be learned as it was pressed', { id: null, lateId: () => 'hazel' }]
  ])('nor one that is only what the address said of itself, %s (KAN-14344)', async (_, over) => {
    vi.useFakeTimers()
    const outcome = sendStop(target(over))
    await vi.advanceTimersByTimeAsync(1)
    expect(sent).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    await expect(outcome).resolves.toBe('failed')
  })

  it('an id of its own does', async () => {
    await expect(sendStop(target())).resolves.toBe('stopped')
  })

  it('says so when another printer names itself there', async () => {
    vi.useFakeTimers()
    who = 'other'
    const outcome = sendStop(later())
    await vi.advanceTimersByTimeAsync(2000)
    expect(stopState.why).toBe('elsewhere')
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(outcome).resolves.toBe('failed')
  })

  it('a record of another printer at an address takes no stop away: with no id it is sent, said to be not confirmed', async () => {
    vi.useFakeTimers()
    who = 'unknown'
    noteAnotherThere(HERE)
    const outcome = sendStop(target({ id: null }))
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toHaveBeenCalled()
    expect(stopState.why).toBe('unproven')
    await vi.advanceTimersByTimeAsync(10_000)
    await outcome
  })
})

describe('a printer without an id', () => {
  it('at an address where another was before and names itself now, unsaved: still sent, not confirmed', async () => {
    vi.useFakeTimers()
    who = 'other'
    noteSeen('hazel', HERE)
    const outcome = sendStop(target({ id: null }))
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(outcome).resolves.toBe('failed')
    expect(sent.mock.calls.length).toBeGreaterThan(1)
    expect(stopState.why).toBe('unproven')
  })

  it('Try again still goes to its address, the only way there is', async () => {
    vi.useFakeTimers()
    who = 'other'
    noteSeen('hazel', HERE)
    sendStop(target({ id: null }))
    await vi.advanceTimersByTimeAsync(10_000)
    sent.mockClear()
    tryStopAgain()
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toHaveBeenCalledOnce()
  })

  it('where nothing was known before, nothing is asked and nothing is taken away', async () => {
    vi.useFakeTimers()
    who = 'other'
    const outcome = sendStop(target({ id: null }))
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(outcome).resolves.toBe('failed')
    expect(stopState.why).toBe('unproven')
  })
})

describe('one machine, by name and by number', () => {
  const BY_NUMBER = 'http://192.168.1.20'
  afterEach(() => useAliases(() => []))

  it('is the same address, and only its last printer counts there', () => {
    useAliases(a => a === HERE ? [BY_NUMBER] : [])
    noteSeen('hazel', HERE)
    expect(seenThere('hazel', BY_NUMBER)).toBe(true)
    noteSeen('oak', HERE)
    expect(seenThere('hazel', HERE)).toBe(false)
    noteAnotherThere(HERE)
    expect(seenThere('oak', BY_NUMBER)).toBe(false)
  })
})

describe('the record of who is at an address', () => {
  it('follows the right printer seen there again, and is gone on another network', () => {
    noteAnotherThere(HERE)
    noteSeen('hazel', HERE)
    expect(knownThere(HERE)).toBe('hazel')
    window.dispatchEvent(new Event('online'))
    expect(knownThere(HERE)).toBe(null)
  })
})

describe('the hold while it is asked who answered', () => {
  it('ends 1.5 s after the press, however long the questions take', async () => {
    vi.useFakeTimers()
    const byKey = vi.fn(async () => 'lost' as const)
    useStopRoutes({
      ...routes(),
      ways: () => [{ address: HERE, send: async () => 'stopped' }, { send: byKey }],
      whoIsAt: () => new Promise(resolve => setTimeout(() => resolve({ who: 'unknown' }), 5000))
    })
    sendStop(target())
    await vi.advanceTimersByTimeAsync(1400)
    expect(byKey).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(200)
    expect(byKey).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10_000)
  })
})

describe('after the socket has answered and before it is known who did', () => {
  it('the other ways have already started', async () => {
    vi.useFakeTimers()
    const byKey = vi.fn(async () => 'lost' as const)
    ;(Vue as any).$socket = { connection: { readyState: 1 }, retryNow: vi.fn() }
    socket.stop.mockResolvedValue('ok')
    socket.said.mockReturnValue(new Promise(() => {}))
    useStopRoutes({ ...routes(), ways: () => [{ send: byKey }], whoIsAt: () => new Promise(() => {}) })
    sendStop(target({ store: { state: { config: { apiUrl: HERE } }, getters: {} } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(byKey).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10_000)
  })
})
