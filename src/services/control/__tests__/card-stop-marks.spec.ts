import Vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopKey, forgetCardStop, pressCardStop } from '../card-stop'
import { CANCEL_AFTER_MS, dismissStop, emergencyStop, FAIL_AFTER_MS, stopMarks, tryStopAgain, useStopRoutes, type StopAnswer } from '../emergency-stop'

const socketStop = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: socketStop } }))

const entry = (id: string): DirectoryEntry => Object.assign(activePrintTile('printing', 'operator', false).entry, {
  key: id, endpointId: id, cloud: null, beside: null, lan: null, nearby: null, host: null, saved: [], active: null
})
const nothingOpen = { state: { config: { apiUrl: '' } }, getters: {} }
const marked = (id: string) => !!stopMarks.failed[cardStopKey(entry(id))]

/** What the printer says to the next try, and when. */
let say: () => Promise<StopAnswer>
let connected: string | null = null

beforeEach(() => {
  vi.useFakeTimers()
  connected = null
  say = async () => 'refused'
  useStopRoutes({ connected: () => ({ id: connected }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [{ send: () => say() }] })
})
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  vi.useRealTimers()
  useStopRoutes(null)
  dismissStop()
  stopMarks.failed = {}
})

/** A press that is still unconfirmed when the 2 s are up. */
async function failedPress (id: string) {
  const press = pressCardStop(entry(id), id, nothingOpen)
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  await press
  expect(marked(id)).toBe(true)
}

describe('a card says "NOT stopped" only while that is so (KAN-12733)', () => {
  it('a confirmation at 4 s takes the mark away', async () => {
    say = () => new Promise(resolve => setTimeout(() => resolve('stopped'), 4000))
    await failedPress('ash')
    await vi.advanceTimersByTimeAsync(4000 - FAIL_AFTER_MS)
    expect(marked('ash')).toBe(false)
  })

  it('Try again, confirmed, takes it away', async () => {
    await failedPress('birch')
    say = async () => 'stopped'
    await tryStopAgain()
    expect(marked('birch')).toBe(false)
  })

  it('it goes with its card, also where the press has not been answered yet', async () => {
    await failedPress('fir')
    forgetCardStop(entry('fir'))
    expect(marked('fir')).toBe(false)
    const press = pressCardStop(entry('gum'), 'gum', nothingOpen)
    forgetCardStop(entry('gum'))
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    await press
    expect(marked('gum')).toBe(false)
  })

  it('the toolbar STOP takes it away for its own printer, and leaves another printer\'s', async () => {
    await failedPress('cedar')
    await failedPress('elm')
    connected = 'cedar'
    socketStop.mockResolvedValue('ok')
    // The connection that answers: without one nothing it is said to have answered counts.
    const before = Vue.$socket
    Vue.$socket = { connection: { readyState: 1 }, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() } as never
    await emergencyStop({ $store: { state: { config: { apiUrl: 'http://cedar.local' } }, getters: {} } })
    expect(marked('cedar')).toBe(false)
    expect(marked('elm')).toBe(true)
    Vue.$socket = before
  })
})

describe('a card with no id, and another printer\'s confirmation at its address (KAN-13850)', () => {
  it('keeps its "NOT stopped" when that printer confirmed by its own key', async () => {
    const apiUrl = 'http://shared.local'
    stopMarks.failed.shared = { id: null, apiUrl, name: 'Garage', store: null }
    say = async () => 'stopped'
    await expect(emergencyStop({ $store: nothingOpen }, { id: 'hazel', apiUrl, name: 'Hazel', store: null })).resolves.toBe('stopped')
    expect(stopMarks.failed).toHaveProperty('shared')
  })

  it('keeps it also when that printer confirmed at the address (KAN-14331)', async () => {
    const apiUrl = 'http://shared-too.local'
    stopMarks.failed.shared = { id: null, apiUrl, name: 'Garage', store: null }
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [{ address: apiUrl, send: async () => 'stopped' }] })
    await expect(emergencyStop({ $store: nothingOpen }, { id: 'hazel', apiUrl, name: 'Hazel', store: null })).resolves.toBe('stopped')
    expect(stopMarks.failed).toHaveProperty('shared')
  })
})
