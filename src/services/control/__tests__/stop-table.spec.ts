import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { CANCEL_AFTER_MS, askWhoTheSocketIs, sendStop, emergencyStop, useStopRoutes, type StopTarget } from '../emergency-stop'
import { noteAnotherThere } from '../connection-proof'
import { stopRoutes } from '../stop-ways'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens()

// KAN-13215: over every way there is, a press sends at least what develop sent, case by case. "Stopped" is the only word
// that may be held back.

/** An answer takes a moment, as over a network: every way has gone before the first one can cancel the others. */
const later = <T>(value: T) => w.answers === 'taken'
  ? new Promise<T>(resolve => setTimeout(() => resolve(value), 100))
  : new Promise<T>((_resolve, reject) => { if (w.answers === 'lost') setTimeout(() => reject(new TypeError('Failed to fetch')), 100) })

const left = (way: string) => {
  w.sends.push(way)
  ;(w.moments[way] ??= []).push(Date.now() - w.began)
}
const w = vi.hoisted(() => ({
  /** Every stop that left, by the way it left. */
  sends: [] as string[],
  /** The same with its moment, in ms since the press. */
  moments: {} as Record<string, number[]>,
  began: 0,
  /** What becomes of every stop: it is taken, it is lost, or nobody says anything. */
  answers: 'taken' as 'taken' | 'lost' | 'silent',
  identity: 'match' as 'match' | 'unknown' | 'refused' | 'mismatch',
  /** Who says it is at the address, by the ms since the press. */
  there: null as null | ((ms: number) => string),
  /** Whether the page has a connection: with none a stop over it goes nowhere. */
  connected: true,
  baseURL: '',
  route: { params: {} as { printer?: string } },
  slugs: {} as Record<string, unknown>,
  config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } }
}))

vi.mock('@/store', () => ({
  default: {
    state: { config: w.config, socket: { stalled: false } },
    getters: {
      get 'config/getInstances' () { return w.config.instances },
      get 'config/getDisplayName' () { return 'Hazel' }
    }
  }
}))
vi.mock('@/router', () => ({ default: { get currentRoute () { return w.route } } }))
vi.mock('@/services/printer-pages', () => ({
  isActiveSlug: () => false,
  isForeignSlug: () => false,
  plainHostsOnPage: (): string[] => [],
  pageTarget: (slug: string) => ({ target: w.slugs[slug] ?? null, lost: false }),
  resolveSlug: (slug: string) => w.slugs[slug] ?? null,
  unsavedFor: () => null
}))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverMuonIdentity: async () => ({ endpoint_id: 'hazel' }), printerEmergencyStop: async () => { if (!w.connected) return undefined; left('socket'); return later({ result: 'ok' }) } } }))
vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: {
    get defaults () { return { baseURL: w.baseURL, headers: { common: {} } } },
    post: async () => { left(`signed:${w.baseURL}`); return later({ status: 200, data: { result: 'ok' } }) }
  }
}))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], config: { relay_url: 'https://relay.test' } },
  heldConnection: async () => ({ fetch: async () => { left('held'); return later(new Response(JSON.stringify({ result: 'ok' }))) } }),
  accessForStop: async () => ({ relay_url: 'https://relay.test' })
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: { cloud: [], found: [] },
  refreshCloudNearby: async () => {},
  lanFetch: async (url: string) => { left(`bare:${new URL(url).origin}`); return later(new Response(JSON.stringify({ result: 'ok' }))) },
  localNetworkPermission: async () => 'granted'
}))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({ cloudRouteOpen: () => true }))
vi.mock('@/services/muon-cloud/identity-check', () => ({
  verifyLocalIdentity: async (_url: string, ids: string[]) => {
    const id = w.there?.(Date.now() - w.began)
    if (id) return ids.includes(id) ? { verdict: 'match' } : { verdict: 'mismatch', foundId: id, foundName: id }
    return w.identity === 'mismatch' ? { verdict: 'mismatch', foundId: 'oak', foundName: 'Oak' } : { verdict: w.identity }
  }
}))
vi.mock('@/services/muon-cloud/iroh', () => ({ postOnce: async () => { left('muon3d'); return later(new Response(JSON.stringify({ result: 'ok' }))) } }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: () => [] }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: () => false, wantsBluetoothFor: () => false }))

const HERE = 'http://hazel.local'
const BY_NUMBER = 'http://192.168.1.20'
const connection = { readyState: 1 }
const fakeStore = store as unknown as NonNullable<StopTarget['store']>
const before = Vue.$socket

/** Control open on the printer at HERE, saved with `id`. */
function open (id: string | null) {
  Object.assign(w.config, { apiUrl: HERE, instances: [{ name: 'Hazel', apiUrl: HERE, active: true, ...(id ? { endpointId: id } : {}) }] })
  w.baseURL = HERE
}
const press = () => emergencyStop({ $store: fakeStore })
const target = (over: Partial<StopTarget>): StopTarget => ({ id: 'hazel', apiUrl: HERE, name: 'Hazel', store: null, ...over })

/** develop's ways to the open printer. */
const OPEN = ['socket', `signed:${HERE}`, 'held', 'muon3d']

const cases: Array<[string, () => unknown, string[]]> = [
  ['open, the socket proven', () => { open('hazel'); askWhoTheSocketIs(HERE); return press() }, OPEN],
  ['open, a password printer not proven', () => { open('hazel'); w.identity = 'refused'; return press() }, OPEN],
  ['open and proven, another once named there', () => { open('hazel'); askWhoTheSocketIs(HERE); noteAnotherThere(HERE); return press() }, OPEN],
  ['open, not proven, another once named there', () => { open('hazel'); w.identity = 'refused'; noteAnotherThere(HERE); return press() }, OPEN],
  ['open with no id, another once named there', () => { open(null); noteAnotherThere(HERE); return press() }, ['socket', `signed:${HERE}`]],
  ['a printer page not connected, with a saved address', () => {
    w.route = { params: { printer: 'hazel-1' } }
    w.slugs['hazel-1'] = { kind: 'local', instance: { apiUrl: BY_NUMBER, endpointId: 'hazel' } }
    w.config.instances = [{ apiUrl: BY_NUMBER, endpointId: 'hazel' }]
    return press()
  }, ['held', 'muon3d', `bare:${BY_NUMBER}`]],
  ['a card at a plain address', () => sendStop(target({ moved: true })), ['held', 'muon3d', `bare:${HERE}`]],
  ['the no-access screen, no id', () => { open(null); localSession.refused = { apiUrl: HERE, printerId: null }; return press() }, ['socket', `signed:${HERE}`]],
  ['the no-access screen, the refusal naming it', () => { open('hazel'); w.identity = 'refused'; localSession.refused = { apiUrl: HERE, printerId: 'hazel' }; return press() }, OPEN],
  ['the no-access screen, the refusal naming another id than the saved one', () => { open('older'); w.identity = 'refused'; localSession.refused = { apiUrl: HERE, printerId: 'hazel' }; return press() }, ['socket', `signed:${HERE}`, 'muon3d']],
  ['the stop beside the refusal (NearbyStop)', () => sendStop(target({})), [`bare:${HERE}`, 'held', 'muon3d']],
  ['nothing open yet, by its id alone', () => sendStop(target({ apiUrl: '' })), ['held', 'muon3d']]
]

beforeEach(() => {
  vi.useFakeTimers()
  Vue.$socket = { connection, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() } as never
  Object.assign(w, { sends: [], moments: {}, answers: 'taken', connected: true, identity: 'match', there: null, baseURL: '', route: { params: {} }, slugs: {} })
  Object.assign(w.config, { apiUrl: '', instances: [] })
  cloudState.printers = []
  printerTransportBinding.remote = false
  localSession.instance = null
  localSession.refused = null
  deferred.printer = null
  deferred.opening = null
  useStopRoutes(stopRoutes)
})
afterEach(() => {
  useStopRoutes(null)
  Vue.$socket = before
  localSession.refused = null
  vi.useRealTimers()
})

/**
 * How often each stop goes, by its way and address, and when: in ms since the press. What a press is told, and by whom it is
 * confirmed, may change only when it ends (KAN-14331). Where nobody answers, a send holds back the next try for 2 s at most
 * (ANSWER_WITHIN_MS): it then goes beside it at its usual time, so 0, 2300 and 4900 (KAN-14639). That is so at an address
 * and over a connection that is open already; a fresh dial by key (Muon3D) goes one at a time, and the stop's own connection
 * and the page's are one send each.
 */
const OFTEN: Record<string, Record<'taken' | 'lost' | 'silent', Record<string, string>>> = {
  'open, the socket proven': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'open, a password printer not proven': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'open and proven, another once named there': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'open, not proven, another once named there': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'open with no id, another once named there': {
    taken: { socket: '0', 'signed:http://hazel.local': '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900' }
  },
  'a printer page not connected, with a saved address': {
    taken: { held: '0', muon3d: '0', 'bare:http://192.168.1.20': '0' },
    lost: { held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000', 'bare:http://192.168.1.20': '0 400 1100 2400 3700 5000' },
    silent: { held: '0 2300 4900', muon3d: '0', 'bare:http://192.168.1.20': '0 2300 4900' }
  },
  'a card at a plain address': {
    taken: { held: '0', muon3d: '0', 'bare:http://hazel.local': '0' },
    lost: { held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000', 'bare:http://hazel.local': '0 400 1100 2400 3700 5000' },
    silent: { held: '0 2300 4900', muon3d: '0', 'bare:http://hazel.local': '0 2300 4900' }
  },
  'the no-access screen, no id': {
    taken: { socket: '0', 'signed:http://hazel.local': '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900' }
  },
  'the no-access screen, the refusal naming it': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'the no-access screen, the refusal naming another id than the saved one': {
    taken: { socket: '0', 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { socket: '0', 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { socket: '0', 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'the stop beside the refusal (NearbyStop)': {
    taken: { 'bare:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { 'bare:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'nothing open yet, by its id alone': {
    taken: { held: '0', muon3d: '0' },
    lost: { held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { held: '0 2300 4900', muon3d: '0' }
  }
}

describe.each(['taken', 'lost', 'silent'] as const)('a press sends as often as ever, and at the same moments, where every stop is %s', answers => {
  it.each(cases)('%s', async (name, start) => {
    w.answers = answers
    w.began = Date.now()
    start()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(Object.fromEntries(Object.entries(w.moments).map(([way, at]) => [way, at.join(' ')]))).toEqual(OFTEN[name][answers])
  })
})

/** The scenes in which more than one thing happens during a press. */
const during: Array<[string, () => unknown]> = [
  ['the connection is made again', () => {
    open('hazel')
    w.connected = false
    Vue.$socket!.connection = null as never
    setTimeout(() => { w.connected = true; Vue.$socket!.connection = { ...connection } as never }, 350)
    return press()
  }],
  ['nothing its address answers can confirm it, as it has no id', () => sendStop(target({ id: null }))],
  ['an id is learned', () => {
    let late: string | null = null
    setTimeout(() => { late = 'hazel' }, 500)
    return sendStop(target({ id: null, lateId: () => late }))
  }],
  ['an id is learned, then a second one that nobody here knows', () => {
    const at = (ms: number) => ms < 700 ? 'hazel' : 'rowan'
    w.there = at
    return sendStop(target({ id: null, lateId: () => Date.now() - w.began < 500 ? null : at(Date.now() - w.began) }))
  }],
  ['a second printer, not known here, answers at its address in between', () => {
    w.there = ms => ms < 250 || ms > 2000 ? 'hazel' : 'elm'
    return sendStop(target({}))
  }],
  ['a second one, 200 ms after', () => { open('hazel'); setTimeout(press, 200); return press() }],
  ['another printer, known here, has the address from 250 ms on', () => {
    cloudState.printers = [{ id: 'oak', name: 'Oak' }] as never
    setTimeout(() => { w.identity = 'mismatch' }, 250)
    return sendStop(target({}))
  }]
]
/**
 * As `OFTEN`. Both tables were run once with the program of 5374b2dd, before KAN-14331 (27 December 2026): the same but for three.
 * Where every stop is taken, an address got 2 tries after an id was learned there, and gets 6 now. Where every stop is lost, one
 * that has named another printer known here got a third try, and gets 2 now. Where every stop is silent it gets 2 too, at
 * 0 and 2300: by 4900 that printer has named itself there, so nothing goes (the same delay of one try as '0 400').
 * (KAN-14639)
 */
const OFTEN_DURING: typeof OFTEN = {
  'the connection is made again': {
    taken: { 'signed:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { 'signed:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000', socket: '400' },
    silent: { 'signed:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0', socket: '400' }
  },
  'nothing its address answers can confirm it, as it has no id': {
    taken: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000' },
    lost: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000' },
    silent: { 'bare:http://hazel.local': '0 2300 4900' }
  },
  // That printer stops by its own key, which says nothing of this one: the address goes on being tried (KAN-14331).
  'an id is learned': {
    taken: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '500', muon3d: '500' },
    lost: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '500 900 1600 2900 4200 5500', muon3d: '500 900 1600 2900 4200 5500' },
    silent: { 'bare:http://hazel.local': '0 2300 4900', held: '500 2800 5400', muon3d: '500' }
  },
  // The address answers as that second one, and as it is not known to be another printer, it goes on being tried (KAN-14344).
  'an id is learned, then a second one that nobody here knows': {
    taken: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '500', muon3d: '500' },
    lost: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '500 900 1600 2900 4200 5500', muon3d: '500 900 1600 2900 4200 5500' },
    silent: { 'bare:http://hazel.local': '0 2300 4900', held: '500 2800 5400', muon3d: '500' }
  },
  'a second printer, not known here, answers at its address in between': {
    taken: { 'bare:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { 'bare:http://hazel.local': '0 400 1100 2400 3700 5000', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { 'bare:http://hazel.local': '0 2300 4900', held: '0 2300 4900', muon3d: '0' }
  },
  'a second one, 200 ms after': {
    taken: { socket: '0 200', 'signed:http://hazel.local': '0 200', held: '0 200', muon3d: '0 200' },
    lost: { socket: '0 200', 'signed:http://hazel.local': '0 200 400 600 1100 1300 2400 2600 3700 3900 5000 5200', held: '0 200 400 600 1100 1300 2400 2600 3700 3900 5000 5200', muon3d: '0 200 400 600 1100 1300 2400 2600 3700 3900 5000 5200' },
    silent: { socket: '0 200', 'signed:http://hazel.local': '0 200 2300 2500 4900 5100', held: '0 200 2300 2500 4900 5100', muon3d: '0 200' }
  },
  'another printer, known here, has the address from 250 ms on': {
    taken: { 'bare:http://hazel.local': '0', held: '0', muon3d: '0' },
    lost: { 'bare:http://hazel.local': '0 400', held: '0 400 1100 2400 3700 5000', muon3d: '0 400 1100 2400 3700 5000' },
    silent: { 'bare:http://hazel.local': '0 2300', held: '0 2300 4900', muon3d: '0' }
  }
}

describe.each(['taken', 'lost', 'silent'] as const)('so does one during which something happens, where every stop is %s', answers => {
  it.each(during)('%s', async (name, start) => {
    w.answers = answers
    w.began = Date.now()
    start()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS + 200)
    expect(Object.fromEntries(Object.entries(w.moments).map(([way, at]) => [way, at.join(' ')]))).toEqual(OFTEN_DURING[name][answers])
  })
})

describe('a press sends never less than develop did', () => {
  it.each(cases)('%s', async (_case, start, develop) => {
    start()
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
    expect(w.sends).toEqual(expect.arrayContaining(develop))
  })
})
