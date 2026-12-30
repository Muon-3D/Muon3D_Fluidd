import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { ASKS_FOR_MS, CANCEL_AFTER_MS, FAIL_AFTER_MS, askWhoTheSocketIs, dismissStop, emergencyStop, markStopped, noteKlipperReady, noteKlipperShutdown, openPrinter, sendStop, stopMarks, stopNotMine, stopShown, stopState, tryStopAgain, useStopRoutes } from '../emergency-stop'
import { forgetAddresses, knownThere, namedLast, noteAnotherThere, noteKept, noteSeen } from '../connection-proof'
import { noteReading, noteRestarted } from '../restarts'
import { stopRoutes } from '../stop-ways'
import { pressCardStop } from '../card-stop'
import { noteOpenStarted } from '@/services/printer-pages/generation'
import { SocketActions } from '@/api/socketActions'
import { agreedWords } from '@/components/layout/stop-words'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens()

// KAN-12607 safety review: a stop reaches the printer it was pressed for and no other, and "Stopped <name>" is only ever
// said of that printer. The stop function and its ways run together here, against a small world that knows which printer
// each address and each id really is, and writes down which printer every stop reached.

const w = vi.hoisted(() => ({
  /** Which printer really is at an address. */
  at: {} as Record<string, string>,
  /** Every printer a stop reached, in order. */
  stops: [] as string[],
  /** The ways that take a stop and never answer: 'socket', 'http', 'held', 'muon3d'. */
  frozen: new Set<string>(),
  /** How long a way takes to connect before it can send: 'held', 'muon3d'. */
  dial: {} as Record<string, number>,
  /** Whose connection the socket is. */
  socketOf: null as string | null,
  /** The socket takes a stop and cannot say who it is. */
  mute: false,
  /** The notice, or the note that ends a pending start, throws. */
  noticeBroken: false,
  interruptBroken: false,
  /** Building the Muon3D way throws, as on damaged saved data. */
  brokenBuilder: false,
  held: new Set<string>(),
  signals: [] as AbortSignal[],
  /** A printer that says who it is to nobody without a sign-in: what the signed-in question gets. */
  locked: null as number | null,
  /** The ways the printer itself refuses: 'muon3d', 'http' (the plain request to an address). */
  refusing: new Set<string>(),
  /** Muon3D's nearby list, while it is still being read. */
  listing: null as Promise<void> | null,
  route: { params: {} as { printer?: string } },
  active: null as string | null,
  slugs: {} as Record<string, unknown>,
  /** The page's printer is no longer saved at its address. */
  lost: false,
  config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } },
  baseURL: '',
  name: '',
  dispatch: vi.fn(),
  /** How many saved entries were given a mark. */
  marks: 0,
  /** Whoever is asked who is at an address says nothing at all. */
  silent: false,
  /** How much longer than usual whoever is asked who is at an address takes to answer. */
  slow: 0,
  /** How many plain stops went to an address, answered or not. */
  httpSends: 0,
  /** How long each plain stop in turn takes to be answered once it has arrived: none where the list has run out. */
  httpLate: [] as number[],
  /** What the open connection calls the printer, null for its id. */
  calls: null as string | null,
  /** What a printer calls itself, over every way it is asked: its id where nothing is set. */
  names: {} as Record<string, string>,
  /** Every address the page's own request took a stop to. */
  posts: [] as string[],
  /** An address still says who it is, and a stop sent there is lost. */
  deaf: false,
  /** How many of the next stops through Muon3D leave and are lost on the way. */
  losing: 0,
  /** The way on which every stop is refused and counted, and how often it was. */
  refuses: '' as '' | 'muon3d' | 'held',
  refusals: 0,
  /** What this page's lists already say. */
  lists: { found: [] as unknown[], cloud: [] as unknown[], cloudAt: 0 }
}))

/** One case of a table: its name, and what is done. */
type Deed = [string, () => void]
type TimedDeed = [string, number, () => void]
type Press = [string, () => unknown]

const never = () => new Promise<never>(() => { /* no answer */ })
const ok = () => new Response(JSON.stringify({ result: 'ok' }))
function reach (way: string, printer: string | undefined, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  if (signal) w.signals.push(signal)
  if (!printer || (w.deaf && way === 'http')) return Promise.reject(new TypeError('Failed to fetch'))
  w.stops.push(printer)
  return w.frozen.has(way) ? never() : Promise.resolve(true)
}
const originOf = (url: string) => new URL(url).origin
/** A printer behind a sign-in: it turns away the plain stop and the question who it is alike. */
const lockedAway = () => {
  w.locked = 401
  w.refusing.add('http')
}

vi.mock('@/store', () => ({
  default: {
    dispatch: w.dispatch,
    commit: (type: string, instance: Record<string, unknown>) => { if (type === 'config/setStopMark') instance.stopMark = `mark ${++w.marks}` },
    state: { config: w.config, socket: { stalled: false } },
    getters: {
      get 'config/getInstances' () { return w.config.instances },
      get 'config/getCurrentInstance' () { return w.config.instances.find(i => i.active) },
      get 'config/getDisplayName' () { return w.name }
    }
  }
}))
vi.mock('../connection-proof', async original => {
  const real = await original<typeof import('../connection-proof')>()
  return { ...real, seenThere: (id: string, address: string) => { if (w.noticeBroken) throw new Error('broken'); return real.seenThere(id, address) } }
})
vi.mock('@/services/print-start/interrupt', async original => {
  const real = await original<typeof import('@/services/print-start/interrupt')>()
  return { ...real, notePrintInterrupted: () => { if (w.interruptBroken) throw new Error('broken'); real.notePrintInterrupted() } }
})
vi.mock('@/router', () => ({ default: { get currentRoute () { return w.route } } }))
vi.mock('@/services/printer-pages', () => ({
  isActiveSlug: (slug: string) => slug === w.active,
  isForeignSlug: () => false,
  plainHostsOnPage: (): string[] => [],
  pageTarget: (slug: string) => ({ target: w.slugs[slug] ?? null, lost: w.lost }),
  resolveSlug: (slug: string) => w.slugs[slug] ?? null,
  unsavedFor: () => null
}))
vi.mock('@/api/socketActions', () => ({
  SocketActions: { serverMuonIdentity: vi.fn(async () => w.socketOf && !w.mute ? { endpoint_id: w.socketOf, name: w.calls ?? w.names[w.socketOf] ?? w.socketOf } : undefined), printerEmergencyStop: vi.fn(async () => { const taken = w.socketOf ? await reach('socket', w.socketOf) : undefined; return taken ? { result: 'ok' } : undefined }) }
}))
vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: {
    get defaults () { return { baseURL: w.baseURL, headers: { common: {} } } },
    get: async () => w.locked === null ? { status: 404 } : { status: w.locked },
    post: async (_url: string, _data: unknown, o: { signal: AbortSignal }) => { w.posts.push(w.baseURL); await reach('http', w.at[w.baseURL], o.signal); return { status: 200, data: { result: 'ok' } } }
  }
}))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], status: {}, config: { relay_url: 'https://relay.test' } },
  heldConnection: (id: string) => {
    if (!w.held.has(id)) return null
    const open = {
      fetch: async (_p: string, i: RequestInit) => {
        if (w.refuses === 'held') {
          w.refusals += 1
          return new Response('{}', { status: 403 })
        }
        await reach('held', id, i.signal!)
        return ok()
      }
    }
    return w.dial.held ? new Promise(resolve => setTimeout(() => resolve(open), w.dial.held)) : Promise.resolve(open)
  },
  accessForStop: async () => ({ relay_url: 'https://relay.test' })
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: w.lists,
  lanAddresses: (l: { aliases: string[] }) => l.aliases,
  refreshCloudNearby: async () => { await w.listing },
  lanFetch: async (url: string, i: RequestInit) => {
    w.httpSends += 1
    const late = w.httpLate.shift()
    await reach('http', w.at[originOf(url)], i.signal!)
    if (late) await new Promise(resolve => setTimeout(resolve, late))
    return w.refusing.has('http') ? new Response('{}', { status: 403 }) : ok()
  },
  localNetworkPermission: async () => 'granted'
}))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({
  cloudRouteOpen: (id: string) => {
    if (w.brokenBuilder) throw new Error('broken')
    return (cloudState.printers as Array<{ id: string }>).some(p => p.id === id)
  }
}))
vi.mock('@/services/muon-cloud/identity-check', () => ({
  compareIdentity: (identity: { endpoint_id?: string } | undefined, ids: string[]) => ({ verdict: !identity?.endpoint_id ? 'unknown' : ids.includes(identity.endpoint_id) ? 'match' : 'mismatch' }),
  verifyLocalIdentity: async (url: string, ids: string[]) => {
    await new Promise(resolve => setTimeout(resolve, 20 + w.slow))
    if (w.silent) await never()
    if (w.locked !== null) return { verdict: 'refused' }
    const found = w.at[originOf(url)]
    return !found ? { verdict: 'unknown' } : ids.includes(found) ? { verdict: 'match' } : { verdict: 'mismatch', foundId: found, foundName: w.names[found] ?? found }
  }
}))
vi.mock('@/services/muon-cloud/iroh', () => ({
  postOnce: async (_relay: string, id: string, _route: string, _path: string, signal: AbortSignal, sending?: () => void, needless?: () => boolean) => {
    if (w.dial.muon3d) await new Promise(resolve => setTimeout(resolve, w.dial.muon3d))
    if (needless?.()) throw new Error('already confirmed')
    if (w.losing > 0) {
      w.losing -= 1
      sending?.()
      throw new TypeError('Lost on the way')
    }
    if (w.refuses === 'muon3d') {
      w.refusals += 1
      return new Response('{}', { status: 403 })
    }
    sending?.()
    await reach('muon3d', id, signal)
    return w.refusing.has('muon3d') ? new Response('{}', { status: 403 }) : ok()
  }
}))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: () => [] }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: () => false, wantsBluetoothFor: () => false }))

const HAZEL = 'http://hazel.local'
const OAK = 'http://oak.local'
const socket = {
  connection: null as { readyState: number } | null,
  retryNow: vi.fn(),
  replaceIfSilentSince: vi.fn(),
  // Really closes: nothing is open until a new connection is made.
  close: vi.fn(() => { if (socket.connection) socket.connection.readyState = 3 })
}
const account = (...ids: string[]) => { cloudState.printers = ids.map(id => ({ id, name: id })) as never }
const saved = (id: string | null, apiUrl: string, active = false) => ({ name: id ?? 'x', apiUrl, active, ...(id ? { endpointId: id } : {}) })

/** Control on a local printer, by its address. */
function onLocal (id: string | null, apiUrl: string, physical = id ?? 'nobody') {
  Object.assign(w.config, { apiUrl, instances: [saved(id, apiUrl, true)] })
  Object.assign(w, { baseURL: apiUrl, socketOf: physical, name: id ?? 'x' })
  w.at[apiUrl] = physical
  printerTransportBinding.remote = false
}
/** Control on a printer through Muon3D. */
function onMuon3d (id: string) {
  Object.assign(w.config, { apiUrl: MANAGED_API_URL, instances: [saved(null, MANAGED_API_URL, true)] })
  Object.assign(w, { baseURL: MANAGED_API_URL, socketOf: id, name: id })
  w.held.add(id)
  cloudState.activePrinterId = id
  printerTransportBinding.remote = true
}
const press = () => emergencyStop({ $store: store as never })
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const before = Vue.$socket

beforeEach(() => {
  vi.useFakeTimers()
  Vue.$socket = socket as never
  socket.connection = { readyState: 1 }
  // Nothing an earlier test's socket said at an address carries over.
  noteOpenStarted()
  Object.assign(w, { at: {}, stops: [], socketOf: null, signals: [], route: { params: {} }, active: null, slugs: {}, baseURL: '', name: '', locked: null, listing: null, mute: false, noticeBroken: false, interruptBroken: false, brokenBuilder: false })
  Object.assign(w, { calls: null, names: {}, posts: [], lost: false, silent: false, slow: 0, httpSends: 0, httpLate: [], deaf: false, losing: 0, refuses: '', refusals: 0 })
  Object.assign(w.lists, { found: [], cloud: [], cloudAt: 0 })
  w.refusing.clear()
  Object.assign(w.config, { apiUrl: '', instances: [] })
  w.frozen.clear()
  w.held.clear()
  w.dial = {}
  cloudState.activePrinterId = null
  cloudState.printers = []
  cloudState.status = {}
  Object.assign(discoveryState, { cloud: [], found: [] })
  localSession.instance = null
  localSession.refused = null
  printerTransportBinding.remote = false
  useStopRoutes(stopRoutes)
})

afterEach(async () => {
  // Also for a press that asks its address first.
  await run(ASKS_FOR_MS + 1000)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('two printers: the one Control was on before, then the one it is on now', () => {
  // The id of the last printer opened through Muon3D is kept in storage, and outlives its session.
  for (const previous of ['local', 'Muon3D'] as const) {
    for (const now of ['local', 'Muon3D'] as const) {
      for (const linked of [true, false]) {
        if (now === 'Muon3D' && !linked) continue
        it(`${previous} Oak, then ${now} Hazel${linked ? '' : ' (Hazel not on the account)'}: a quiet socket never sends Hazel's stop to Oak`, async () => {
          account('oak', ...(linked ? ['hazel'] : []))
          w.held.add('oak')
          if (previous === 'Muon3D') cloudState.activePrinterId = 'oak'
          if (now === 'local') onLocal('hazel', HAZEL)
          else onMuon3d('hazel')
          if (previous === 'local') { w.at[OAK] = 'oak'; w.config.instances.push(saved('oak', OAK)) }
          w.frozen = new Set(['socket'])
          press()
          await run(CANCEL_AFTER_MS + 1000)
          expect(w.stops.length).toBeGreaterThan(1)
          expect([...new Set(w.stops)]).toEqual(['hazel'])
          expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
        })
      }
    }
  }

  it('a local printer that is also on the account still has its own Muon3D route, by its own id', async () => {
    account('oak', 'hazel')
    cloudState.activePrinterId = 'oak'
    onLocal('hazel', HAZEL)
    socket.connection = null
    w.socketOf = null
    delete w.at[HAZEL]
    press()
    await run(1000)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it('a printer open by an address with no known id goes nowhere but that address', async () => {
    account('oak')
    w.held.add('oak')
    cloudState.activePrinterId = 'oak'
    onLocal(null, HAZEL, 'hazel')
    // The entry marked active is another printer's: it says nothing about the one at this address.
    w.config.instances = [saved('oak', OAK, true), saved(null, HAZEL)]
    w.at[OAK] = 'oak'
    w.frozen = new Set(['socket', 'http'])
    press()
    await run(CANCEL_AFTER_MS)
    expect([...new Set(w.stops)]).toEqual(['hazel'])
    expect(stopState.phase).toBe('failed')
  })

  it('on the page of a printer that is still opening, the stop is for that printer, not the one Control is still on', async () => {
    account('oak', 'hazel')
    onLocal('oak', OAK)
    w.active = 'oak-1'
    w.route = { params: { printer: 'hazel-1234' } }
    w.slugs['hazel-1234'] = { kind: 'cloud', slug: 'hazel-1234', printerId: 'hazel' }
    press()
    await run(1000)
    expect([...new Set(w.stops)]).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
  })
})

describe('a page whose printer was forgotten while it waited (KAN-13412)', () => {
  const waiting = (id: string | null) => {
    onLocal('oak', OAK)
    w.lost = true
    w.route = { params: { printer: 'hazel-1234' } }
    w.slugs['hazel-1234'] = { kind: 'local', slug: 'hazel-1234', instance: { name: 'hazel', apiUrl: HAZEL, ...(id ? { endpointId: id } : {}) } }
  }

  it.each([['with a key', 'hazel'], ['without one', null]])('sends nothing to another printer at its old address, and says so: %s', async (_, id) => {
    waiting(id)
    w.at[HAZEL] = 'birch'
    press()
    await run(FAIL_AFTER_MS + 100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'withheld', printerName: 'Hazel' })
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual([])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'withheld' })
  })

  it('another printer that is known here was the last to name itself there: said at once, the address is asked for ten seconds, and nothing goes there', async () => {
    waiting('hazel')
    noteAnotherThere(HAZEL, 'oak')
    press()
    await run(0)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: true, printerName: 'Hazel', there: 'oak' })
    await run(ASKS_FOR_MS - 100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: true })
    await run(200)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: false })
    expect(w.stops).toEqual([])
  })

  it('a connection open at its old address that has named another printer is not what this page shows: it gets nothing, and stays open', async () => {
    waiting('hazel')
    onLocal(null, HAZEL, 'birch')
    await askWhoTheSocketIs(HAZEL)
    press()
    await run(CANCEL_AFTER_MS + 100)
    expect(w.stops).toEqual([])
    expect(socket.close).not.toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'withheld' })
  })

  it('does not say that nothing could be sent while a way by its own key is still being made', async () => {
    account('oak', 'hazel')
    waiting('hazel')
    w.at[HAZEL] = 'birch'
    w.dial = { muon3d: FAIL_AFTER_MS + 1000 }
    press()
    await run(FAIL_AFTER_MS + 100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await run(1500)
    expect([...new Set(w.stops)]).toEqual(['hazel'])
    expect(stopState.phase).toBe('stopped')
  })

  it('without an id, the address locked, and another printer saved here the last to name itself there: the stop still goes there', async () => {
    waiting(null)
    noteAnotherThere(HAZEL, 'oak')
    w.at[HAZEL] = 'hazel'
    w.locked = 401
    press()
    await run(2000)
    expect(w.stops).toContain('hazel')
  })

  it('stops the printer that says it is this one there, and never calls it stopped by its name alone', async () => {
    waiting(null)
    w.at[HAZEL] = 'hazel'
    press()
    await run(FAIL_AFTER_MS + 100)
    expect([...new Set(w.stops)]).toEqual(['hazel'])
    expect(stopState.phase).toBe('failed')
    expect(stopState.why).not.toBe('withheld')
  })
})

it('says that another printer goes by the name here while the stop has failed, and not once it has landed (KAN-13412)', async () => {
  account('oak', 'hazel')
  onLocal('oak', OAK)
  w.dial = { muon3d: FAIL_AFTER_MS + 1000 }
  sendStop({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null, otherHere: true })
  expect(stopState.socketOther).toBe(false)
  await run(FAIL_AFTER_MS + 100)
  expect(stopState).toMatchObject({ phase: 'failed', socketOther: true })
  await run(1500)
  expect([...new Set(w.stops)]).toEqual(['hazel'])
  expect(stopState).toMatchObject({ phase: 'stopped', socketOther: false })
})

describe('a printer opened by its address alone', () => {
  // Nothing said which printer it is until it answered: what it said then is kept with the session it opened.
  const typed = (entry: string, learnedId: string | null, physical: string) => {
    account('hazel', 'oak')
    onLocal(entry, HAZEL, physical)
    localSession.instance = { name: '', apiUrl: HAZEL, socketUrl: '', active: true, ...(learnedId ? { learnedId } : {}) }
  }

  it('has its own Muon3D route once it has said who it is', async () => {
    typed('hazel', 'hazel', 'hazel')
    socket.connection = null
    w.socketOf = null
    delete w.at[HAZEL]
    press()
    await run(1000)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState.phase).toBe('stopped')
  })

  it('has its identity checked too: another printer at the address later is not taken for it', async () => {
    typed('hazel', 'hazel', 'oak')
    w.frozen = new Set(['muon3d'])
    press()
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
  })

  it.each(['oak', null])('never takes the id of the printer saved at that address before (it said it is %s)', async learned => {
    // Oak is at the address now, and was opened there; the entry saved there is still Hazel's, and is marked active.
    typed('hazel', learned, 'oak')
    w.frozen = new Set(['socket', 'http'])
    press()
    await run(CANCEL_AFTER_MS)
    expect([...new Set(w.stops)]).toEqual(['oak'])
  })
})

describe('an open socket that has itself named another printer', () => {
  /** On Hazel's page, the socket already answered that it is `physical`. */
  const said = async (id: string | null, physical: string | null) => {
    onLocal(id, HAZEL, physical ?? 'nobody')
    w.socketOf = physical
    askWhoTheSocketIs(HAZEL)
    await run(0)
    press()
    await run(100)
  }
  const overSocket = () => vi.mocked(SocketActions.printerEmergencyStop)

  it('with a known id it is what the page shows, known here or not: it goes there at once, and is said of a new identity', async () => {
    account('hazel', 'oak')
    w.frozen = new Set(['muon3d'])
    await said('hazel', 'oak')
    expect(overSocket()).toHaveBeenCalledOnce()
    expect(socket.close).not.toHaveBeenCalled()
    // Over the socket, at the address, and Hazel's own key.
    expect([...w.stops].sort()).toEqual(['hazel', 'oak', 'oak'])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, newName: 'oak', printerName: 'hazel', socketOther: false })
  })

  it('with no id, a different saved printer: the same', async () => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances.push(saved('oak', OAK))
    askWhoTheSocketIs(HAZEL)
    await run(0)
    press()
    await run(100)
    expect(overSocket()).not.toHaveBeenCalled()
    expect(socket.close).toHaveBeenCalled()
    expect(w.stops).toContain('oak')
  })

  it.each([
    ['the same name', 'Walnut', 'Walnut', true],
    ['one name written two ways', 'walnut', 'Walnut ', true],
    ['two real names', 'Boxwood', 'Walnut', false],
    ['neither with a real name', 'Muon3D', 'Muon M1', true],
    ['no name here', '', 'Walnut', true],
    ['the product\'s name here', 'Muon3D', 'Walnut', true],
    ['a default name on the other', 'Boxwood', ' printer ', true],
    ['its own address as the name here', 'HTTP://Hazel.local/', 'Walnut', true],
    ['the app\'s default name here (KAN-14344)', 'fluidd', 'Walnut', true],
    ['the app\'s default name on the other (KAN-14344)', 'Boxwood', 'Fluidd', true],
    ['a default name of the printer\'s software (KAN-14344)', 'klipper', 'Walnut', true],
    ['numbers of an address it no longer has (KAN-14344)', '192.168.1.77', 'Walnut', true],
    ['a network name on the other (KAN-14344)', 'Boxwood', 'walnut.local', true],
    ['an address as each name', 'hazel.local', 'oak.local', true]
  ])('with no id and a saved printer elsewhere, %s', async (_, here, there, sent) => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances = [{ ...saved(null, HAZEL, true), name: here }, { ...saved('oak', OAK), name: there }]
    askWhoTheSocketIs(HAZEL)
    await run(0)
    press()
    await run(100)
    expect(overSocket()).toHaveBeenCalledTimes(sent ? 1 : 0)
    expect(socket.close).toHaveBeenCalledTimes(sent ? 0 : 1)
  })

  it.each([
    ['no address', { apiUrl: undefined, name: 'Walnut' }],
    ['a name and a network name that are not text', { apiUrl: OAK, name: 42, mdnsHost: 7 }]
  ])('with no id, a damaged saved entry with %s costs no stop over the socket, and what it holds is not called stopped (KAN-14331)', async (_, damage) => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances.push({ ...saved('oak', OAK), ...damage })
    askWhoTheSocketIs(HAZEL)
    await run(0)
    const outcome = press()
    // At once: in the press itself.
    expect(overSocket()).toHaveBeenCalledOnce()
    await run(100)
    expect(socket.close).not.toHaveBeenCalled()
    await run(CANCEL_AFTER_MS)
    await expect(outcome).resolves.toBe('failed')
  })

  it('with no id, a damaged entry at the address itself costs no stop over the socket, and an id another entry holds is not called stopped (KAN-14331)', async () => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances = [{ ...saved(null, HAZEL, true), name: 42, mdnsHost: 7 }, saved('oak', OAK)]
    askWhoTheSocketIs(HAZEL)
    await run(0)
    const outcome = press()
    expect(overSocket()).toHaveBeenCalledOnce()
    await run(CANCEL_AFTER_MS)
    await expect(outcome).resolves.toBe('failed')
  })

  it('with no id, a printer that is not saved: sent as before', async () => {
    await said(null, 'oak')
    expect(overSocket()).toHaveBeenCalledOnce()
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('one that has said nothing yet gets the stop at once', () => {
    onLocal('hazel', HAZEL, 'oak')
    press()
    expect(overSocket()).toHaveBeenCalledOnce()
    expect(socket.close).not.toHaveBeenCalled()
  })
})

describe('with no id, only what this press hears counts', () => {
  let n = 0
  const overSocket = () => vi.mocked(SocketActions.printerEmergencyStop)
  const identity = () => vi.mocked(SocketActions.serverMuonIdentity)

  /** On an entry with no id, whose address an earlier connection said was Hazel. Oak is saved elsewhere. */
  const seenEarlier = async () => {
    const at = `http://remembered-${n++}.local`
    onLocal(null, at, 'hazel')
    // It calls itself by the name the entry is saved under.
    w.names.hazel = 'x'
    w.config.instances.push(saved('oak', OAK))
    askWhoTheSocketIs(at)
    await run(0)
    // Another connection to it since, which cannot say who it is.
    socket.connection = { readyState: 1 }
    w.mute = true
    return at
  }
  const phasesFor = async (ms: number) => {
    const phases = new Set<string>()
    for (let i = 0; i < ms / 50; i++) { await run(50); phases.add(stopState.phase) }
    return phases
  }

  it('an address never gives "Stopped", though it is the printer seen there before', async () => {
    const at = await seenEarlier()
    socket.connection = null
    w.socketOf = null
    w.at[at] = 'hazel'
    press()
    const phases = await phasesFor(CANCEL_AFTER_MS)
    expect(w.stops).toContain('hazel')
    expect(phases).not.toContain('stopped')
  })

  it('a connection naming an unsaved printer, not the one seen before: still sent everywhere, only not confirmed', async () => {
    const at = await seenEarlier()
    w.mute = false
    w.socketOf = 'birch'
    w.at[at] = 'birch'
    askWhoTheSocketIs(at)
    await run(0)
    press()
    expect(overSocket()).toHaveBeenCalledOnce()
    const phases = await phasesFor(CANCEL_AFTER_MS)
    // Once over the connection, and again and again to the address.
    expect(w.stops.filter(p => p === 'birch').length).toBeGreaterThan(2)
    expect(socket.close).not.toHaveBeenCalled()
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null, socketOther: false })
  })

  it('and every repeat goes out on its time to the end, over each connection and to the address; Try again sends afresh', async () => {
    const at = await seenEarlier()
    w.mute = false
    w.socketOf = 'birch'
    w.at[at] = 'birch'
    askWhoTheSocketIs(at)
    await run(0)
    const overConnection = () => overSocket().mock.calls.length
    const toAddress = () => w.stops.filter(p => p === 'birch').length - overConnection()

    press()
    expect(overConnection()).toBe(1)
    let now = 0
    const until = async (ms: number) => { await run(ms - now); now = ms }
    // The way's own schedule: 300 ms after an answer, doubling, at most 1200. A question of 20 ms comes before each wait.
    const due = [0, 300, 900, 2100, 3300, 4500, 5700]
    for (const [i, time] of due.entries()) {
      await until(time + 150)
      expect(toAddress()).toBe(i + 1)
      // A connection made again in the press gets the stop too.
      if (time === 900) socket.connection = { readyState: 1 }
      if (time === 2100) expect(overConnection()).toBe(2)
    }
    await until(CANCEL_AFTER_MS + 3000)
    expect(toAddress()).toBe(due.length)
    expect(overConnection()).toBe(2)
    expect(socket.close).not.toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null, trying: false })

    tryStopAgain()
    expect(overConnection()).toBe(3)
    await run(0)
    expect(toAddress()).toBe(due.length + 1)
  })

  it('an address naming an unsaved printer, not the one seen before: sent again and again, only not confirmed', async () => {
    const at = await seenEarlier()
    socket.connection = null
    w.socketOf = null
    w.at[at] = 'birch'
    press()
    const phases = await phasesFor(CANCEL_AFTER_MS)
    expect(w.stops.filter(p => p === 'birch').length).toBeGreaterThan(1)
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null, socketOther: false })
  })

  for (const when of ['while a question is still open on it', 'on a connection made during the press'] as const) {
    it(`an unsaved printer named ${when}: not confirmed, and nothing is held back`, async () => {
      const at = await seenEarlier()
      w.at[at] = 'birch'
      if (when === 'while a question is still open on it') {
        identity().mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ endpoint_id: 'birch', name: 'birch' }), 500)))
        askWhoTheSocketIs(at)
        press()
      } else {
        socket.connection = null
        w.socketOf = null
        press()
        w.mute = false
        w.socketOf = 'birch'
        socket.connection = { readyState: 1 }
      }
      const phases = await phasesFor(CANCEL_AFTER_MS)
      expect(overSocket()).toHaveBeenCalled()
      expect(w.stops.filter(p => p === 'birch').length).toBeGreaterThan(2)
      expect(phases).not.toContain('stopped')
      expect(socket.close).not.toHaveBeenCalled()
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null, socketOther: false })
    })
  }

  it('the connection open at the press proves by its answer, though it cannot say who it is', async () => {
    await seenEarlier()
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
  })

  it('a question still open on it is waited for: another saved printer is never "Stopped"', async () => {
    const at = await seenEarlier()
    identity().mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ endpoint_id: 'oak', name: 'oak' }), 500)))
    askWhoTheSocketIs(at)
    press()
    expect(overSocket()).toHaveBeenCalledOnce()
    const phases = await phasesFor(CANCEL_AFTER_MS)
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', socketOther: true })
  })

  it('a refused identity question counts as silence', async () => {
    const at = await seenEarlier()
    identity().mockImplementationOnce(() => new Promise((resolve, reject) => setTimeout(() => reject(Object.assign(new Error('refused'), { code: 401 })), 500)))
    askWhoTheSocketIs(at)
    press()
    await run(1000)
    expect(stopState.phase).toBe('stopped')
  })

  it('a name of another saved printer that comes after "Stopped" puts the notice right at once', async () => {
    const at = await seenEarlier()
    const target = openPrinter(store as never)!
    sendStop(target)
    await run(100)
    expect(stopState.phase).toBe('stopped')
    markStopped('card', target)
    w.mute = false
    w.socketOf = 'oak'
    askWhoTheSocketIs(at)
    await run(0)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', socketOther: true })
    expect(stopMarks.stopped.card).toBeUndefined()
    expect(stopMarks.failed.card).toBeDefined()
    delete stopMarks.failed.card
  })
})

describe('a card or its menu, by the names rule of the header', () => {
  const MAPLE = 'http://maple.local'
  const NEWT = 'http://newt.local'
  const entry = (name: string, apiUrl: string, id?: string) => ({ name, apiUrl, active: false, ...(id ? { endpointId: id } : {}) })

  /** The card (its button, or its menu: both press this) of an entry with no id, while Newt answers at its address. */
  const pressed = async (here: string, there: string, damage: unknown[] = []) => {
    onLocal('hazel', HAZEL)
    const own = entry(here, MAPLE)
    w.config.instances.push(own, entry(there, NEWT, 'newt'), ...damage as never[])
    w.at[MAPLE] = 'newt'
    pressCardStop({ key: 'maple', saved: [own], active: null, lan: { host: 'maple.local' } } as never, here, store as never)
    // The first send goes at once, before the address has answered.
    await run(0)
    expect(w.stops).toEqual(['newt'])
    await run(CANCEL_AFTER_MS)
  }

  it('another saved printer with another real name: nothing more goes there, and a different printer is said', async () => {
    await pressed('Maple', 'Newt')
    expect(w.stops).toEqual(['newt'])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', otherPrinter: 'newt' })
    expect(SocketActions.printerEmergencyStop).not.toHaveBeenCalled()
  })

  it.each([
    ['the same name', 'Maple', 'Maple'],
    ['no real name on either', 'Muon3D', 'Muon M1'],
    ['a real name on one only', 'Muon3D', 'Newt']
  ])('%s: it keeps sending, not confirmed', async (_, here, there) => {
    await pressed(here, there)
    expect(w.stops.length).toBeGreaterThan(1)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', otherPrinter: null })
  })

  it('a damaged item in the saved list costs no stop', async () => {
    await pressed('Maple', 'Maple', [null, 7])
    expect(w.stops.length).toBeGreaterThan(1)
  })

  it('the page has no HTTP client yet: its address gets the stop all the same', async () => {
    onLocal('hazel', HAZEL)
    const { httpClientActions } = await import('@/api/httpClientActions') as unknown as { httpClientActions: Record<string, unknown> }
    const was = Object.getOwnPropertyDescriptor(httpClientActions, 'defaults')!
    Object.defineProperty(httpClientActions, 'defaults', { configurable: true, get: () => { throw new TypeError('No client') } })
    try {
      const [way] = stopRoutes.ways({ id: null, apiUrl: HAZEL, name: 'Workshop', store: {} as never })
      const sent = way.send(new AbortController().signal)
      await run(1000)
      await expect(sent).resolves.toBe('stopped')
      expect(w.stops).toEqual(['hazel'])
    } finally {
      Object.defineProperty(httpClientActions, 'defaults', was)
    }
  })

  it('an id that is no text costs it none of its ways', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const waysOf = (id: unknown) => stopRoutes.ways({ id: id as string, apiUrl: HAZEL, name: 'Hazel', store: null }).length
    expect(waysOf(5)).toBe(waysOf('5'))
    expect(waysOf(5)).toBeGreaterThan(1)
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

describe('the first stop goes over the socket and to the address, always', () => {
  it('though the socket answers before any timer: the address gets exactly one', async () => {
    onLocal('hazel', HAZEL)
    press()
    // In the press itself, before anything is answered.
    expect(w.stops).toEqual(['hazel', 'hazel'])
    await run(CANCEL_AFTER_MS + 1000)
    expect(stopState.phase).toBe('stopped')
    expect(SocketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    expect(w.stops).toEqual(['hazel', 'hazel'])
  })

  it('a way that throws costs no other its stop', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ })
    onLocal('hazel', HAZEL)
    const other = vi.fn(async () => 'lost' as const)
    useStopRoutes({ ...stopRoutes, ways: () => [{ send: () => { throw new Error('broken') } }, { send: other }] })
    press()
    expect(other).toHaveBeenCalledOnce()
    vi.mocked(console.error).mockRestore()
  })
})

describe('a connection a press has left', () => {
  const overSocket = () => vi.mocked(SocketActions.printerEmergencyStop)
  /** With no id, the socket had named Oak, which is saved elsewhere; nothing else answers at the address. */
  const pressedOnOak = async () => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances.push(saved('oak', OAK))
    delete w.at[HAZEL]
    askWhoTheSocketIs(HAZEL)
    await run(0)
    press()
    await run(200)
    expect(overSocket()).not.toHaveBeenCalled()
  }

  it('is not tried again by that press, and a new one is', async () => {
    await pressedOnOak()
    socket.connection!.readyState = 1
    await run(300)
    expect(socket.close).toHaveBeenCalledOnce()
    expect(overSocket()).not.toHaveBeenCalled()
    w.socketOf = 'hazel'
    socket.connection = { readyState: 1 }
    await run(200)
    expect(overSocket()).toHaveBeenCalledOnce()
  })

  it.each([['hazel', 1], ['oak', 0]])('with an id, one made while the address is being asked goes by its own word: %s', async (named, times) => {
    account('hazel', 'oak')
    onLocal('hazel', HAZEL, 'oak')
    delete w.at[HAZEL]
    noteAnotherThere(HAZEL, 'oak')
    w.frozen = new Set(['muon3d'])
    socket.connection = null
    press()
    await run(300)
    w.socketOf = named
    socket.connection = { readyState: 1 }
    await run(200)
    // It has not said who it is yet.
    expect(overSocket()).not.toHaveBeenCalled()
    askWhoTheSocketIs(HAZEL)
    await run(200)
    expect(overSocket()).toHaveBeenCalledTimes(times)
    expect(socket.close).toHaveBeenCalledTimes(times ? 0 : 1)
  })

  it('is judged afresh by a new press. The one before has heard two printers there, so that does not settle it: six more requests, all to the entry\'s own address (KAN-14331)', async () => {
    await pressedOnOak()
    socket.connection!.readyState = 1
    w.socketOf = 'hazel'
    w.names.hazel = 'x'
    askWhoTheSocketIs(HAZEL)
    await run(0)
    expect(w.posts).toEqual([HAZEL])
    const outcome = press()
    expect(overSocket()).toHaveBeenCalledOnce()
    await expect(outcome).resolves.toBe('stopped')
    // One of the new press, and what the one before repeats until its time is over, as every press does that is not confirmed.
    await run(CANCEL_AFTER_MS)
    expect(w.posts).toEqual(Array(1 + 1 + 6).fill(HAZEL))
    expect(w.stops).toEqual(['hazel'])
  })
})

describe('the connection that counts is the one open at the press', () => {
  // A fresh address each: what a socket first said at an address is remembered.
  let n = 0
  const overSocket = () => vi.mocked(SocketActions.printerEmergencyStop)

  /** Pressed with the socket cut, which is then made again and cannot say who it is. */
  const cutAndReopened = async (id: string | null) => {
    const at = `http://fresh-${n++}.local`
    onLocal(id, at, 'hazel')
    w.mute = true
    socket.connection = null
    overSocket().mockResolvedValueOnce(undefined)
    press()
    await run(100)
    socket.connection = { readyState: 1 }
    await run(500)
    // Still sent over it, at once. With an id the address has confirmed before the socket is back.
    expect(overSocket()).toHaveBeenCalledTimes(id === null ? 2 : 1)
    return at
  }

  it('no id, open at the press: its answer is the proof', async () => {
    onLocal(null, `http://fresh-${n++}.local`, 'hazel')
    w.names.hazel = 'x'
    w.mute = true
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
  })

  it('the address calls itself by another real name than the entry: that answer is no proof any more (KAN-14331)', async () => {
    onLocal(null, `http://fresh-${n++}.local`, 'hazel')
    w.mute = true
    press()
    await run(CANCEL_AFTER_MS)
    expect(overSocket()).toHaveBeenCalledOnce()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('no id, made again during the press and silent: never "Stopped"', async () => {
    await cutAndReopened(null)
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 100; i++) { await run(100); phases.add(stopState.phase) }
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  /** The entry's name, and what the connection made again calls itself once it says who it is. */
  const namedAgain = async (entry: string, calls: string) => {
    const at = await cutAndReopened(null)
    w.config.instances[0].name = entry
    expect(stopState.phase).not.toBe('stopped')
    Object.assign(w, { mute: false, calls })
    askWhoTheSocketIs(at)
    await run(0)
  }

  it('and stopped once it says who it is within the press, by the very name the entry is saved under', async () => {
    await namedAgain('Hazel', ' hazel ')
    expect(stopState.phase).toBe('stopped')
  })

  it.each([
    ['another name', 'Hazel', 'Oak', 'Oak'],
    ['a name nobody gave it', 'Hazel', 'Muon M1', 'Muon M1'],
    ['the name nobody gave either', 'Muon M1', 'Muon M1', 'Muon M1'],
    ['no name', 'Hazel', '', '']
  ])('not where it says %s: not confirmed, and what answers there is named (KAN-14192)', async (_, entry, calls, answersAs) => {
    await namedAgain(entry, calls)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', answersAs })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', answersAs })
  })

  it('the same where it has said so before its answer comes', async () => {
    const at = `http://fresh-${n++}.local`
    onLocal(null, at, 'hazel')
    w.config.instances[0].name = 'Hazel'
    socket.connection = null
    overSocket().mockResolvedValueOnce(undefined)
    press()
    await run(50)
    w.calls = 'Oak'
    socket.connection = { readyState: 1 }
    askWhoTheSocketIs(at)
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', answersAs: 'Oak' })
  })

  it('with an id: as before, by what the address says', async () => {
    await cutAndReopened('hazel')
    await run(2000)
    expect(stopState.phase).toBe('stopped')
  })
})

describe('a socket that names a printer after the stop left and before its answer', () => {
  let n = 0
  /** Another way to the printer, never answered: how often it was dialled, and how often when the socket was left. */
  let dials = 0
  let dialsWhenLeft: number | null = null

  /** Pressed on an entry called `x`; the socket then says it is `oak`, saved elsewhere as `there`, then answers. */
  const namedMidway = async (id: string | null, there: string) => {
    const at = `http://midway-${n++}.local`
    onLocal(id, at, 'oak')
    w.config.instances.push({ ...saved('oak', OAK), name: there })
    vi.mocked(SocketActions.printerEmergencyStop).mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ result: 'ok' }), 300)))
    dials = 0
    dialsWhenLeft = null
    useStopRoutes({ ...stopRoutes, ways: () => [{ send: async () => { dials++; return 'lost' as const } }] })
    press()
    await run(100)
    askWhoTheSocketIs(at)
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) {
      await run(50)
      phases.add(stopState.phase)
      if (dialsWhenLeft === null && socket.close.mock.calls.length) dialsWhenLeft = dials
    }
    return phases
  }

  it('no id, a different saved printer: never "Stopped", said at the address, and the other ways go on', async () => {
    const phases = await namedMidway(null, 'oak')
    expect(phases).not.toContain('stopped')
    expect(stopState.socketOther).toBe(true)
    expect(socket.close).toHaveBeenCalled()
    expect(dialsWhenLeft).not.toBeNull()
    expect(dials).toBeGreaterThan(dialsWhenLeft!)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  /** No id; the socket names Oak, another saved printer, so its address is only name-claimed; the ways given answer as set. */
  const guessedPress = async (ways: Array<{ address?: string, send: () => Promise<'refused' | 'lost'> }>, at: string) => {
    onLocal(null, at, 'oak')
    w.config.instances.push({ ...saved('oak', OAK), name: 'oak' })
    // The stop over the socket and to the address leaves, and no answer comes over the socket.
    vi.mocked(SocketActions.printerEmergencyStop).mockImplementationOnce(() => new Promise(() => { /* never answers */ }))
    useStopRoutes({ ...stopRoutes, ways: () => ways })
    press()
    await run(100)
    askWhoTheSocketIs(at)
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) {
      await run(50)
      phases.add(stopState.phase)
    }
    return phases
  }

  it('(a) no id, one way refuses, the stop at the name-claimed address is unanswered: not confirmed, never "did not take it"', async () => {
    const at = `http://midway-${n++}.local`
    const phases = await guessedPress([{ send: async () => 'refused' as const }], at)
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed' })
  })

  it('(b) no id, the way and the name-claimed address both refuse, all ended: the socket\'s stop there is still in doubt, so not confirmed', async () => {
    const at = `http://midway-${n++}.local`
    const phases = await guessedPress([{ send: async () => 'refused' as const }, { address: at, send: async () => 'refused' as const }], at)
    expect(phases).not.toContain('stopped')
    expect(stopState.phase).toBe('failed')
    // A refusal from an address another printer holds says nothing about this one (the ways, on 'refused'), and the
    // socket has no refusal of its own: the stop that left there over the socket stays in doubt.
    expect(stopState.why).toBe('unconfirmed')
  })

  it('no id, and another saved entry of the same name holds that id: it gets the stop, and is not called stopped (KAN-14331)', async () => {
    expect(await namedMidway(null, 'x')).not.toContain('stopped')
    expect(socket.close).not.toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('with an id: as before', async () => {
    const phases = await namedMidway('hazel', 'oak')
    expect(phases).not.toContain('stopped')
    expect(stopState.why).toBe('elsewhere')
  })
})

describe('nothing about the notice can cost the stop', () => {
  /** Pressed on a printer whose id is known: it goes over the socket before anything else is awaited. */
  const pressedKnown = async () => {
    onLocal('hazel', HAZEL)
    const done = press()
    expect(SocketActions.printerEmergencyStop).toHaveBeenCalledTimes(1)
    // Over the socket and to the address, both in the press.
    expect(w.stops).toEqual(['hazel', 'hazel'])
    await run(100)
    await expect(done).resolves.toBe('stopped')
  }

  it('a printer with a known id: sent in the same tick as the press, and resolved', async () => {
    await pressedKnown()
  })

  for (const [what, broken] of [['updating the notice', 'noticeBroken'], ['ending a pending start', 'interruptBroken']] as const) {
    it(`${what} throws: still sent in the same tick, and reported`, async () => {
      const reported = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ })
      w[broken] = true
      await pressedKnown()
      expect(reported).toHaveBeenCalled()
      reported.mockRestore()
    })
  }
})

describe('a way that cannot be built, with no open socket', () => {
  /** Pressed on Hazel with the socket gone: the ways are all there is. */
  const pressCut = (...more: Array<ReturnType<typeof saved>>) => {
    onLocal('hazel', HAZEL)
    w.config.instances.push(...more)
    socket.connection = null
    w.socketOf = null
    delete w.at[HAZEL]
    return press()
  }

  it('the others are still built and dialled in the same press', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ })
    const other = 'http://hazel-2.local'
    w.at[other] = 'hazel'
    w.brokenBuilder = true
    const done = pressCut(saved('hazel', other))
    await run(1000)
    // Its other saved address comes after the Muon3D way in the list.
    expect(w.stops).toEqual(['hazel'])
    await expect(done).resolves.toBe('stopped')
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
  })

  it('no way at all can be read: reported, and never "Stopped"', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ })
    useStopRoutes({ ...stopRoutes, ways: () => { throw new Error('broken') } })
    const done = pressCut()
    const phases = new Set<string>()
    for (let i = 0; i < (CANCEL_AFTER_MS + 1000) / 100; i++) { await run(100); phases.add(stopState.phase) }
    await expect(done).resolves.toBe('failed')
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable' })
    expect(w.stops).toEqual([])
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
  })
})

describe('the network drops during a press and comes back with another printer at the address', () => {
  /** The first question about who is there gets no answer, or the right one, before the drop. */
  it.each(['no answer', 'the right printer'])('its answer is not taken for the first one\'s (who was there at first: %s)', async first => {
    account('oak')
    onLocal('hazel', HAZEL)
    if (first === 'no answer') delete w.at[HAZEL]
    w.frozen = new Set(['socket', 'http'])
    press()
    await run(2500)
    // Back, on a new connection, and it is Oak that has the address now.
    w.at[HAZEL] = 'oak'
    w.socketOf = 'oak'
    w.frozen.clear()
    socket.connection = { readyState: 1 }
    askWhoTheSocketIs(HAZEL)
    const phases = new Set<string>()
    for (let i = 0; i < 60; i++) { await run(50); phases.add(stopState.phase) }
    // The new connection named Oak before anything went over it: nothing did, and it was closed.
    expect(socket.close).toHaveBeenCalled()
    expect([...phases]).toEqual(['failed'])
    expect(stopState).toMatchObject({ phase: 'failed', printerName: 'hazel', socketOther: true })
  })
})

describe('no printer open', () => {
  it('does not hide what became of a stop that is still under way', async () => {
    onLocal('hazel', HAZEL)
    w.frozen = new Set(['socket', 'http'])
    press()
    await run(100)
    sendStop(null)
    expect(stopState).toMatchObject({ phase: 'sending', printerName: 'hazel' })
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', printerName: 'hazel' })
  })

  it.each([['a last-active id left in storage', ''], ['the Muon3D placeholder restored with it, and nothing opened', MANAGED_API_URL]])('says so and sends nothing, with %s', async (_what, apiUrl) => {
    account('oak')
    w.held.add('oak')
    cloudState.activePrinterId = 'oak'
    w.config.apiUrl = apiUrl
    press()
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual([])
    expect(stopState.phase).toBe('none')
  })
})

describe('a printer with an id nobody here knows is at the open address: perhaps the one meant, installed afresh', () => {
  beforeEach(() => {
    account('hazel')
    onLocal('hazel', HAZEL, 'new-one')
    askWhoTheSocketIs(HAZEL)
  })

  it('the stop goes out at once, over its open connection too, which stays open, and is never called "Stopped"', async () => {
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(0)
    // The socket and the address, in the same step as the press.
    expect(w.stops.filter(p => p === 'new-one')).toHaveLength(2)
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) { await run(50); phases.add(stopState.phase) }
    expect([...phases]).toEqual(['failed'])
    expect(stopState).toMatchObject({ why: 'elsewhere', newIdentity: true, newKnown: false, newName: 'new-one', printerName: 'hazel' })
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('Try again goes out at once too, and says the same: it may well be the one meant', async () => {
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    w.stops.length = 0
    tryStopAgain()
    await run(0)
    expect(w.stops.filter(p => p === 'new-one').length).toBeGreaterThan(0)
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, printerName: 'hazel' })
  })

  it('the printer meant confirming over its own key is still "Stopped", with nothing said of a new identity', async () => {
    press()
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'stopped', newIdentity: false, printerName: 'hazel' })
  })

  it.each([
    ['linked while its page is open', () => {}],
    ['in the account\'s list, which came after the page had asked, with a socket that cannot say who it is', () => {
      socket.connection = { readyState: 1 }
      w.mute = true
      noteAnotherThere(HAZEL, 'new-one')
      noteKept(socket.connection, 'new-one')
    }]
  ])('%s: the page still shows it, so the stop and Try again go to it at once', async (_, before) => {
    await run(0)
    before()
    account('hazel', 'new-one')
    w.frozen = new Set(['held', 'muon3d'])
    for (const again of [false, true]) {
      w.stops.length = 0
      if (again) tryStopAgain()
      else press()
      await run(0)
      // The socket and the address, in the same step as the press.
      expect(w.stops.filter(p => p === 'new-one')).toHaveLength(2)
      await run(CANCEL_AFTER_MS + 100)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, newKnown: true, newName: 'new-one', printerName: 'hazel' })
    }
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('known already when the page opened, which closed its connection: the address is only asked', async () => {
    account('hazel', 'new-one')
    socket.connection = null
    w.socketOf = null
    noteAnotherThere(HAZEL, 'new-one')
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    expect(w.stops).not.toContain('new-one')
    expect(stopState).toMatchObject({ phase: 'failed', newIdentity: false })
  })

  it('a socket that names itself only after the press still gets it, where the address was only asked', async () => {
    account('hazel', 'new-one')
    socket.connection = { readyState: 1 }
    noteAnotherThere(HAZEL, 'new-one')
    delete w.at[HAZEL]
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(50)
    expect(w.stops).not.toContain('new-one')
    askWhoTheSocketIs(HAZEL)
    await run(150)
    expect(w.stops).toContain('new-one')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true })
    expect(socket.close).not.toHaveBeenCalled()
  })
})

describe('the card of a printer that was installed afresh: as on its own page', () => {
  /** Oak is open; Hazel's card is pressed, and `there` answers at Hazel's saved address. */
  const pressed = (there: string) => {
    onLocal('oak', OAK)
    w.config.instances.push(saved('hazel', HAZEL))
    w.at[HAZEL] = there
    pressCardStop({ key: 'hazel', endpointId: 'hazel', saved: [saved('hazel', HAZEL)], active: null } as never, 'Hazel', store as never)
  }

  it('the stop goes the moment the address has given an id nobody here knows, once, and is never called "Stopped"', async () => {
    pressed('new-one')
    await run(30)
    expect(w.stops).toEqual(['new-one'])
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) { await run(50); phases.add(stopState.phase) }
    expect([...phases]).toEqual(['failed'])
    expect(stopState).toMatchObject({ why: 'elsewhere', newIdentity: true, newName: 'new-one', printerName: 'Hazel' })
    expect(w.stops).toEqual(['new-one'])
    expect(Object.keys(stopMarks.failed)).toContain('hazel')
    expect(stopMarks.stopped.hazel).toBeUndefined()
  })

  const alive: Array<[string, () => void]> = [
    ['online in the account', () => { cloudState.printers = [{ id: 'hazel', name: 'hazel', online: true }] as never }],
    ['answering over Muon3D', () => { cloudState.status = { hazel: { reachable: true } } as never }],
    ['listed nearby', () => { discoveryState.cloud = [{ printerId: 'HAZEL', localAddrs: [] }] as never }],
    ['found on this network', () => { discoveryState.found = [{ endpointId: 'hazel', host: '192.168.1.30' }] as never }],
    ['on a connection Control holds', () => { w.held.add('hazel') }]
  ]
  it.each(alive)('a printer that is %s, with no word from its own key yet: an id saved nowhere at its saved address gets the stop under another name, never "Stopped"', async (_, shows) => {
    w.frozen = new Set(['held', 'muon3d'])
    shows()
    pressed('smew')
    await run(100)
    expect(w.stops).toContain('smew')
    await run(CANCEL_AFTER_MS)
    expect(w.stops.filter(p => p === 'smew')).toHaveLength(1)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, setUpAfresh: false, printerName: 'Hazel' })
    expect(agreedWords({ ...stopState })?.detail).toContain('A different printer is at Hazel\'s address.')
  })

  it('a nickname the person gave it is no name the printer gave itself: an id saved nowhere that answers by it is a different printer', async () => {
    w.frozen = new Set(['held', 'muon3d'])
    w.names.smew = 'Workshop'
    pressed('smew')
    Object.assign(w.config.instances[w.config.instances.length - 1], { ownName: 'Workshop' })
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toContain('smew')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, setUpAfresh: false, newName: 'Workshop' })
  })

  it('an id saved nowhere that answers by the name this printer last gave itself: the words say it may have been set up afresh', async () => {
    w.frozen = new Set(['held', 'muon3d'])
    discoveryState.found = [{ endpointId: 'hazel', host: '192.168.1.30', name: 'Workshop' }] as never
    w.names.smew = 'Workshop'
    pressed('smew')
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toContain('smew')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, setUpAfresh: true })
  })

  it('this printer has proved itself by its own key first: an id saved nowhere at its saved address gets nothing', async () => {
    w.held.add('hazel')
    pressed('smew')
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
  })

  it('a saved name that cannot be read holds nothing back, whatever else is shown (KAN-14344)', async () => {
    w.frozen = new Set(['held', 'muon3d'])
    discoveryState.found = [{ endpointId: 'hazel', host: '192.168.1.30' }] as never
    pressed('new-one')
    Object.defineProperty(w.config.instances[1], 'name', { get () { throw new Error('damaged') } })
    await run(100)
    expect(w.stops).toContain('new-one')
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('failed')
  })

  it('one the account shows offline is not alive', async () => {
    w.frozen = new Set(['muon3d'])
    cloudState.printers = [{ id: 'hazel', name: 'hazel', online: false }] as never
    cloudState.status = { hazel: { reachable: false } } as never
    pressed('new-one')
    await run(30)
    expect(w.stops).toContain('new-one')
  })

  it('a known printer there gets nothing', async () => {
    account('new-one')
    pressed('new-one')
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual([])
  })

  it('nor does an unknown one at the address of a printer that is not saved there: it was heard of nearby with its own id', async () => {
    onLocal('oak', OAK)
    w.at[HAZEL] = 'new-one'
    pressCardStop({ key: 'hazel', endpointId: 'hazel', host: 'hazel.local', saved: [], active: null } as never, 'Hazel', store as never)
    await run(CANCEL_AFTER_MS + 100)
    expect(w.stops).toEqual([])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unreachable', newIdentity: false })
  })

  it('one that will not say who it is now, and gave that id there last: the stop goes, not confirmed', async () => {
    noteAnotherThere(HAZEL, 'new-one')
    w.locked = 401
    pressed('new-one')
    await run(100)
    expect(w.stops).toEqual(['new-one'])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it.each([
    ['its card', () => pressed('new-one')],
    ['its own page', () => { onLocal('hazel', HAZEL, 'new-one'); press() }]
  ])('from %s, with the answer lost: not confirmed to the end, never that it did not get there', async (_, start) => {
    w.frozen = new Set(['http', 'socket'])
    start()
    await run(CANCEL_AFTER_MS + 100)
    expect(w.stops).toContain('new-one')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: false })
  })
})

describe('another printer now has the open address', () => {
  beforeEach(() => {
    account('hazel', 'oak')
    onLocal('hazel', HAZEL, 'oak')
    // The page shows what the printer at the address calls itself, and its socket said so when it opened.
    w.name = 'oak'
    askWhoTheSocketIs(HAZEL)
  })
  /** Oak has the address, and nothing here has heard it yet. */
  const unheard = () => {
    socket.connection = { readyState: 1 }
    forgetAddresses()
  }

  for (const by of ['socket', 'http'] as const) {
    it(`its answer over the ${by} is not Hazel's: says a different printer was reached, never "Stopped"`, async () => {
      unheard()
      if (by === 'http') { socket.connection = null; w.socketOf = null }
      w.frozen = new Set(['held', 'muon3d'])
      press()
      // Sent at once: the question of who is there never holds it up.
      await run(0)
      expect(w.stops[0]).toBe('oak')
      const phases = new Set<string>()
      for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) { await run(50); phases.add(stopState.phase) }
      expect([...phases]).toEqual(['failed'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', otherPrinter: 'oak', printerName: 'hazel' })
      // The other printer is not stopped over and over, and Hazel's own way was tried.
      expect(w.stops.filter(p => p === 'oak')).toHaveLength(by === 'socket' ? 2 : 1)
      expect(w.stops).toContain('hazel')
    })
  }

  it('Hazel\'s other ways still stop Hazel, and it is said that the other printer took the stop too', async () => {
    unheard()
    w.dial.muon3d = 60
    press()
    await run(1000)
    expect(w.stops.at(-1)).toBe('hazel')
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel', otherPrinter: 'oak' })
  })

  it('Hazel confirming before it is known who has the address stays "Stopped"', async () => {
    // No socket: the address (Oak) and Hazel's own way are tried at once, and Hazel answers first.
    unheard()
    socket.connection = null
    w.socketOf = null
    w.held.add('hazel')
    const phases: string[] = []
    press()
    for (let i = 0; i < 40; i++) { await run(5); phases.push(stopState.phase) }
    expect(phases).not.toContain('failed')
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel', otherPrinter: 'oak' })
  })

  it('Try again goes to Hazel only: the address must prove itself first now', async () => {
    unheard()
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    w.stops.length = 0
    w.frozen.clear()
    tryStopAgain()
    await run(1000)
    expect([...new Set(w.stops)]).toEqual(['hazel'])
    expect(stopState.phase).toBe('stopped')
  })

  it('Try again with Oak still there: Hazel\'s own key at once, and nothing to Oak, over the address or a socket that is new', async () => {
    unheard()
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    w.stops.length = 0
    // The closed socket reconnected: a new connection, which has said nothing yet.
    socket.connection = { readyState: 1 }
    tryStopAgain()
    await run(0)
    expect(w.stops).toEqual(['hazel'])
    await run(CANCEL_AFTER_MS)
    expect(w.stops).not.toContain('oak')
    expect(stopState).toMatchObject({ phase: 'failed', printerName: 'hazel' })
  })

  it('Try again with Hazel back at the address: sent there as soon as it says so, and "Stopped" on its own word', async () => {
    unheard()
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    w.stops.length = 0
    w.at[HAZEL] = 'hazel'
    w.socketOf = 'hazel'
    socket.connection = { readyState: 1 }
    tryStopAgain()
    await run(0)
    // Hazel's own key goes at once; the address is still being asked.
    expect(w.stops).toEqual(['hazel'])
    await run(30)
    expect(w.stops).toEqual(['hazel', 'hazel'])
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it('Try again while nobody answers at the address: nothing goes there until Hazel says it is there', async () => {
    // KAN-14048: the first press heard another printer at HAZEL, so no stop goes there blind.
    unheard()
    w.frozen = new Set(['held', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    w.stops.length = 0
    delete w.at[HAZEL]
    tryStopAgain()
    await run(1000)
    expect(w.stops).toEqual(['hazel'])
    w.at[HAZEL] = 'hazel'
    await run(1500)
    expect(w.stops.length).toBeGreaterThan(1)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it('the socket saying it is Hazel counts, though the address gives no id', async () => {
    unheard()
    delete w.at[HAZEL]
    w.socketOf = 'hazel'
    w.name = 'hazel'
    press()
    await run(50)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })
})

describe('another printer that is known here named itself last at the open address (row 21b)', () => {
  beforeEach(() => {
    account('hazel', 'oak')
    onLocal('hazel', HAZEL, 'oak')
    // As on a page that closed its connection: the check after opening, or before going back, heard Oak there.
    noteAnotherThere('hazel.local', 'oak')
    socket.connection = null
    w.socketOf = null
    w.name = 'oak'
  })
  const words = () => agreedWords({ ...stopState })

  it('the first press: its own key at once, nothing to Oak, and "Stopped" by its own word', async () => {
    press()
    await run(0)
    expect(w.stops).toEqual(['hazel'])
    await run(1000)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it('while its own way is still connecting: nothing has been sent yet, until it is', async () => {
    w.dial.muon3d = 4000
    w.frozen = new Set(['muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', nothingSent: true })
    await run(2100)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', nothingSent: false })
  })

  it('and the address the moment it says it is Hazel again', async () => {
    w.at[HAZEL] = 'hazel'
    w.frozen = new Set(['muon3d'])
    press()
    await run(0)
    expect(w.stops).toEqual(['hazel'])
    await run(30)
    expect(w.stops).toEqual(['hazel', 'hazel'])
    await run(500)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it('a first press whose answer was lost: Try again asks the address first, too', async () => {
    forgetAddresses()
    w.frozen = new Set(['http', 'muon3d'])
    press()
    await run(FAIL_AFTER_MS)
    // Nothing was known: it went there at once. Oak took it, and only its name came back.
    expect(w.stops).toContain('oak')
    expect(stopState.why).not.toBe('elsewhere')
    w.stops.length = 0
    tryStopAgain()
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toContain('hazel')
    expect(w.stops).not.toContain('oak')
  })

  it('no other way there is: said at once, the question stays open ten seconds, and the stop goes when Hazel answers', async () => {
    account('oak')
    delete w.at[HAZEL]
    press()
    await run(0)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: true, printerName: 'hazel' })
    expect(words()).toEqual({
      title: 'NOT stopped: nothing was sent to hazel',
      detail: 'oak was the last to answer at hazel\'s address, and has its own stop under All printers. To stop hazel, use the stop on its own screen if it shows one, or switch it off at the power.'
    })
    await run(8000)
    expect(w.stops).toEqual([])
    expect(stopState).toMatchObject({ why: 'taken', trying: true })
    w.at[HAZEL] = 'hazel'
    await run(1900)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it.each([
    ['silence', () => { delete w.at[HAZEL] }],
    ['a refusal', () => { w.locked = 401 }],
    ['Oak still', () => {}]
  ])('%s at the address: nothing goes there, the words stay, and it is given up after ten seconds', async (_, there) => {
    account('oak')
    there()
    press()
    await run(9900)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: true })
    await run(200)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'taken', trying: false })
    expect(w.stops).toEqual([])
  })

  it('a socket that has said it is Hazel gets the stop at once all the same, and its answer is the proof', async () => {
    w.socketOf = 'hazel'
    socket.connection = { readyState: 1 }
    askWhoTheSocketIs(HAZEL)
    await run(0)
    noteAnotherThere(HAZEL, 'oak')
    press()
    expect(vi.mocked(SocketActions.printerEmergencyStop)).toHaveBeenCalledOnce()
    await run(0)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
  })

  it.each([
    ['Hazel was seen there since', () => noteSeen('hazel', HAZEL), 'hazel'],
    ['an id nobody here knows was named there since', () => noteAnotherThere(HAZEL, 'new-one'), 'new-one'],
    ['this page has changed network', () => window.dispatchEvent(new Event('online')), 'oak'],
    ['that printer is saved at another port of the same machine', () => w.config.instances.push(saved('oak', 'http://hazel.local:7126')), 'hazel']
  ])('%s: the first press goes to the address at once', async (_, since, there) => {
    since()
    w.at[HAZEL] = there
    press()
    expect(w.stops[0]).toBe(there)
    await run(0)
  })

  it('a damaged saved list costs neither the question nor the stop after it', async () => {
    account('oak')
    w.config.instances.push(null as never)
    w.at[HAZEL] = 'hazel'
    press()
    await run(100)
    expect(w.stops).toEqual(['hazel'])
  })

  it('nor, on the no-access screen, one that is no list at all', async () => {
    localSession.refused = { apiUrl: HAZEL, printerId: 'hazel' }
    // Nothing to call it by either, so its saved name is looked for.
    Object.assign(w, { name: '' })
    w.config.instances = 'damaged' as never
    w.at[HAZEL] = 'hazel'
    press()
    await run(100)
    expect(w.stops).toContain('hazel')
  })

  it('Try again is judged afresh: Hazel seen there meanwhile gets it at once', async () => {
    account('oak')
    press()
    await run(FAIL_AFTER_MS)
    noteSeen('hazel', HAZEL)
    w.at[HAZEL] = 'hazel'
    tryStopAgain()
    expect(w.stops).toEqual(['hazel'])
    await run(0)
  })

  it.each([['of its own', {}], ['this page has only learned', { learned: true as const }]])('with a key %s: a stop of somebody else that is confirmed at the address neither says it has stopped nor ends the question', async (_, more) => {
    account('oak')
    delete w.at[HAZEL]
    let outcome = ''
    sendStop({ id: 'hazel', apiUrl: HAZEL, name: 'Hazel', store: null, ...more }).then(o => { outcome = o })
    socket.connection = { readyState: 1 }
    Object.assign(w, { socketOf: 'oak', mute: true })
    const garage = sendStop({ id: null, apiUrl: HAZEL, name: 'Garage', store: store as never })
    await run(100)
    await expect(garage).resolves.toBe('stopped')
    expect(w.stops).toEqual(['oak'])
    expect(outcome).toBe('')
    w.at[HAZEL] = 'hazel'
    await run(2400)
    expect(w.stops).toContain('hazel')
  })

  it('an answer without an id leaves standing who named itself last', async () => {
    noteAnotherThere(HAZEL)
    press()
    await run(1000)
    expect(w.stops).toEqual(['hazel'])
  })
})

describe('an id learned while the press lasts (KAN-13549)', () => {
  let late: string | null
  const pressed = () => sendStop({ id: null, apiUrl: HAZEL, name: 'Hazel', store: null, lateId: () => late })
  beforeEach(() => {
    account('hazel')
    late = null
    // Whatever takes the address's stop never answers.
    w.at[HAZEL] = 'the door'
    w.frozen = new Set(['http'])
  })

  it('opens that printer\'s own ways at once, beside the address, whose unanswered stop is tried again beside it', async () => {
    pressed()
    await run(1000)
    expect(w.stops).toEqual(['the door'])
    late = 'hazel'
    await run(150)
    expect(w.stops).toEqual(['the door', 'hazel'])
    // That one has stopped, by its own key. Only an id fixed at the press confirms it (KAN-14331).
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', learnedStopped: '', printerName: 'Hazel' })
    await run(CANCEL_AFTER_MS)
    expect(w.stops.filter(p => p === 'hazel')).toHaveLength(1)
    expect(w.stops.filter(p => p === 'the door').length).toBeGreaterThan(1)
  })

  it('another printer\'s id: that one is said to have stopped, and never the one that was pressed (KAN-14331)', async () => {
    account('hazel', 'oak')
    const outcome = pressed()
    await run(1000)
    late = 'oak'
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) { await run(50); phases.add(stopState.phase) }
    // The address's stop has no answer: the next try goes beside it, 2 s on.
    expect(w.stops).toEqual(['the door', 'oak', 'the door'])
    expect(phases).not.toContain('stopped')
    await expect(outcome).resolves.toBe('failed')
    expect(agreedWords({ ...stopState })?.title).toBe('Oak stopped. Hazel: not confirmed.')
  })

  it('opens them once, and not after the press has ended', async () => {
    w.frozen.add('muon3d')
    late = 'hazel'
    pressed()
    await run(CANCEL_AFTER_MS)
    // The address's unanswered stop is tried again beside it; what was learned gets one.
    expect(w.stops.filter(p => p === 'hazel')).toHaveLength(1)
    expect([...new Set(w.stops)]).toEqual(['the door', 'hazel'])
    late = null
    pressed()
    await run(CANCEL_AFTER_MS + 50)
    const ended = w.stops.length
    late = 'hazel'
    await run(1000)
    // Nothing goes once the press has ended, and nothing more by the learned id.
    expect(w.stops).toHaveLength(ended)
    expect(w.stops.filter(p => p === 'hazel')).toHaveLength(1)
  })
})

describe('a printer at a plain address that refuses to say who it is, and was never seen there', () => {
  const card = () => sendStop({ id: 'hazel', apiUrl: OAK, name: 'hazel', store: null, moved: true })
  beforeEach(() => {
    w.at[OAK] = 'hazel'
    w.locked = 401
  })

  it('with no other way: at the end of the retries it did not reach, never that the printer refused', async () => {
    card()
    await run(100)
    expect(stopState.phase).toBe('sending')
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'unreached', trying: false })
    expect(w.stops).toEqual([])
  })

  it('with the nearby list read late: not confirmed yet until the retries are over', async () => {
    let read = () => {}
    w.listing = new Promise<void>(resolve => { read = resolve })
    card()
    await run(100)
    expect(stopState.phase).toBe('sending')
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    read()
    await run(100)
    expect(stopState.why).toBe('unconfirmed')
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'unreached', trying: false })
  })

  /** The socket is at the address Hazel is saved at, and coming back. The press is for another one. */
  const comingBack = (savedAt: string) => {
    onLocal('hazel', savedAt)
    socket.connection = { readyState: 3 }
    w.socketOf = null
    sendStop({ id: 'hazel', apiUrl: OAK, name: 'hazel', store: store as never, moved: true })
  }

  it('with the socket to it still coming back: not confirmed yet, until the press ends', async () => {
    // KAN-14048: nobody was heard at the home address Hazel is saved at, so the stop goes there, and is never confirmed by it.
    comingBack(HAZEL)
    await run(1400)
    expect(w.stops).toEqual([])
    await run(FAIL_AFTER_MS - 1300)
    expect(new Set(w.stops)).toEqual(new Set(['hazel']))
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', trying: true, sentTo: 'hazel.local', nothingSent: false })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', trying: false, sentTo: 'hazel.local', nothingSent: false })
  })

  it('with the socket still coming back to an address where another was heard: nothing sent, not confirmed yet, until the press ends', async () => {
    noteAnotherThere('http://fir.local')
    comingBack('http://fir.local')
    await run(FAIL_AFTER_MS + 100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'unreached', trying: false })
    expect(w.stops).toEqual([])
  })

  it('with another way still open: not confirmed yet, and nothing sent to the address', async () => {
    account('hazel')
    w.frozen = new Set(['muon3d'])
    card()
    await run(100)
    expect(stopState.phase).toBe('sending')
    await run(FAIL_AFTER_MS)
    expect(stopState.why).toBe('unconfirmed')
    // Muon3D's own way alone.
    expect(w.stops).toEqual(['hazel'])
  })
})

describe('the printer refuses on one way while another is still open', () => {
  const pressByKey = (dial: number) => {
    account('hazel')
    w.held.add('hazel')
    w.dial = { held: dial }
    w.refusing.add('muon3d')
    sendStop({ id: 'hazel', apiUrl: '', name: 'hazel', store: null })
  }

  it('says not confirmed yet, and the refusal only when every way has ended', async () => {
    pressByKey(60_000)
    await run(100)
    expect(stopState.phase).toBe('sending')
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'refused', trying: false })
  })

  it('says stopped when the other way confirms, and never that it was not', async () => {
    pressByKey(3000)
    await run(FAIL_AFTER_MS + 100)
    expect(stopState.why).toBe('unconfirmed')
    await run(2000)
    expect(stopState.phase).toBe('stopped')
  })
})

describe('nothing is sent once the printer has confirmed', () => {
  it.each(['held', 'muon3d'])('a way still connecting (%s) sends nothing once another has confirmed', async slow => {
    account('hazel')
    onMuon3d('hazel')
    w.frozen = new Set(['socket'])
    w.dial[slow] = 300
    press()
    await run(2000)
    expect(stopState.phase).toBe('stopped')
    // The socket, and the one way that was quick.
    expect(w.stops).toHaveLength(2)
  })

  it.each(['held', 'muon3d'])('a way still connecting (%s) sends while nothing has confirmed', async slow => {
    account('hazel')
    onMuon3d('hazel')
    w.frozen = new Set(['socket', slow === 'held' ? 'muon3d' : 'held'])
    w.dial[slow] = 300
    press()
    await run(2000)
    expect(w.stops).toHaveLength(3)
    expect(stopState.phase).toBe('stopped')
  })

  it('drops the stop still queued on every way that has gone quiet, the socket too', async () => {
    account('hazel')
    onMuon3d('hazel')
    // The page's own socket and connection are frozen; a new connection gets through.
    w.frozen = new Set(['socket', 'held'])
    const pressedAt = Date.now()
    press()
    await run(600)
    expect(stopState.phase).toBe('stopped')
    // The socket has its moment before it is let go of (KAN-9748).
    await run(1000)
    // The reason is the one that takes the connection it was queued on down with it.
    expect(w.signals.length).toBeGreaterThan(0)
    for (const signal of w.signals) expect(signal.reason).toMatchObject({ name: 'RequestExpired' })
    expect(socket.replaceIfSilentSince).toHaveBeenCalledTimes(1)
    expect(socket.replaceIfSilentSince).toHaveBeenCalledWith(pressedAt)
    const sent = w.stops.length
    await run(60_000)
    expect(w.stops).toHaveLength(sent)
  })

  it('an earlier press that is still waiting is dropped with it', async () => {
    onLocal('hazel', HAZEL)
    w.frozen = new Set(['socket', 'http'])
    sendStop(openPrinter(store as never)!)
    await run(700)
    w.frozen.clear()
    sendStop(openPrinter(store as never)!)
    await run(50)
    expect(stopState.phase).toBe('stopped')
    const sent = w.stops.length
    await run(60_000)
    expect(w.stops).toHaveLength(sent)
  })

  it('a socket that answered is kept', async () => {
    onLocal('hazel', HAZEL)
    press()
    await run(1000)
    expect(stopState.phase).toBe('stopped')
    expect(w.stops).toEqual(['hazel', 'hazel'])
    expect(socket.replaceIfSilentSince).not.toHaveBeenCalled()
  })
})

describe('a locked printer', () => {
  it('whose question is refused still gets the stop with the sign-in, and is not said to be stopped', async () => {
    onLocal('hazel', HAZEL)
    w.locked = 401
    socket.connection = null
    w.socketOf = null
    w.frozen = new Set(['muon3d'])
    // The address takes the stop with the sign-in, and will not say who it is.
    press()
    await run(1000)
    expect(w.stops).toContain('hazel')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('asks again with a renewed sign-in when the first is refused', async () => {
    onLocal('hazel', HAZEL)
    w.locked = 401
    const { httpClientActions } = await import('@/api/httpClientActions') as unknown as { httpClientActions: Record<string, unknown> }
    const was = { get: httpClientActions.get, defaults: Object.getOwnPropertyDescriptor(httpClientActions, 'defaults')! }
    Object.defineProperty(httpClientActions, 'defaults', { configurable: true, get: () => ({ baseURL: w.baseURL, headers: { common: { Authorization: 'Bearer test' } } }) })
    const get = vi.fn(async (_url: string, options: { urgent: boolean }) => options.urgent
      ? { status: 401 }
      : { status: 200, data: { result: { endpoint_id: 'hazel' } } })
    httpClientActions.get = get
    let who: unknown = null
    stopRoutes.whoIsAt(HAZEL, 'hazel').then(found => { who = found })
    await run(100)
    expect(who).toEqual({ who: 'this' })
    expect(get).toHaveBeenCalledTimes(2)
    httpClientActions.get = was.get
    Object.defineProperty(httpClientActions, 'defaults', was.defaults)
  })

  it('refused while the page moves on: the printer the page is on by then is not asked in its place', async () => {
    onLocal('hazel', HAZEL)
    w.locked = 401
    const { httpClientActions } = await import('@/api/httpClientActions') as unknown as { httpClientActions: Record<string, unknown> }
    const was = { get: httpClientActions.get, defaults: Object.getOwnPropertyDescriptor(httpClientActions, 'defaults')! }
    Object.defineProperty(httpClientActions, 'defaults', { configurable: true, get: () => ({ baseURL: w.baseURL, headers: { common: { Authorization: 'Bearer test' } } }) })
    httpClientActions.get = async () => {
      if (w.baseURL === OAK) return { status: 200, data: { result: { endpoint_id: 'oak', name: 'oak' } } }
      w.baseURL = OAK
      return { status: 401 }
    }
    let who: unknown = null
    stopRoutes.whoIsAt(HAZEL, 'hazel').then(found => { who = found })
    await run(1500)
    expect(who).toEqual({ who: 'unknown' })
    httpClientActions.get = was.get
    Object.defineProperty(httpClientActions, 'defaults', was.defaults)
  })

  it('is asked with the sign-in the stop carries, and so can say who it is', async () => {
    onLocal('hazel', HAZEL)
    const get = vi.fn(async () => ({ status: 200, data: { result: { endpoint_id: 'hazel' } } }))
    const { httpClientActions } = await import('@/api/httpClientActions') as unknown as { httpClientActions: Record<string, unknown> }
    const was = httpClientActions.get
    httpClientActions.get = get
    await expect(stopRoutes.whoIsAt(HAZEL, 'hazel')).resolves.toEqual({ who: 'this' })
    expect(get).toHaveBeenCalledWith('/server/muon/identity', expect.objectContaining({ withAuth: false }))
    httpClientActions.get = was
  })
})

describe('asking who is at the address', () => {
  it('says nothing within one limit when neither question is answered', async () => {
    onLocal('hazel', HAZEL)
    delete w.at[HAZEL]
    const { httpClientActions } = await import('@/api/httpClientActions') as unknown as { httpClientActions: Record<string, unknown> }
    const was = httpClientActions.get
    httpClientActions.get = () => never()
    let who: unknown = null
    stopRoutes.whoIsAt(HAZEL, 'hazel').then(found => { who = found })
    await run(1500)
    expect(who).toEqual({ who: 'unknown' })
    httpClientActions.get = was
  })
})

describe('an entry saved without a key (KAN-13412)', () => {
  const ELM = 'http://elm.local'
  /** The card of an entry at `apiUrl` that is not one of `notSame`: it has no id, and Control does not have it open. */
  const card = (apiUrl: string, notSame: string[]) => ({ id: null, apiUrl, name: 'Workshop', store: null, notSame })

  it('the person said it is not Hazel, which has its address and is open: Hazel is not stopped, and nothing says Workshop is', async () => {
    onLocal('hazel', HAZEL)
    await askWhoTheSocketIs(HAZEL)
    const outcome = sendStop(card(HAZEL, ['hazel']))
    await run(CANCEL_AFTER_MS + 1000)
    expect(w.stops).toEqual([])
    await expect(outcome).resolves.toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'denied', printerName: 'Workshop', trying: false })
  })

  it('the same where only the address itself says it is Hazel, within the 2 s of a press', async () => {
    onLocal('oak', OAK)
    w.at[HAZEL] = 'hazel'
    sendStop(card(HAZEL, ['hazel']))
    await run(1900)
    expect(w.stops).toEqual([])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'denied' })
  })

  it('another way that sends after that: from then on nothing says that nothing was sent, nor that the press is over', async () => {
    // An address no other test names: who answered at one is remembered for as long as the page is open.
    const BEECH = 'http://beech.local'
    onLocal('birch', 'http://birch.local')
    account('oak')
    w.at[BEECH] = 'hazel'
    w.dial = { muon3d: 1500 }
    w.frozen = new Set(['muon3d'])
    sendStop({ ...card(BEECH, ['hazel']), alsoBy: 'oak' })
    await run(1000)
    expect(w.stops).toEqual([])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'denied', trying: true, nothingSent: true })
    await run(600)
    expect(w.stops).toEqual(['oak'])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true, nothingSent: false })
    await run(CANCEL_AFTER_MS)
    expect(w.stops).not.toContain('hazel')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: false })
  })

  it('it still is not Hazel once Hazel was reset and has a new key: a stop at its address is not sent', async () => {
    onLocal('oak', OAK)
    w.at[HAZEL] = 'hazel'
    const older = { name: 'Hazel', apiUrl: 'http://hazel-before.local', endpointId: 'hazel-before' }
    const state = { instances: [older, { name: 'Workshop', apiUrl: HAZEL, notSame: ['hazel-before'] }] as Array<Record<string, unknown>> }
    const { mutations } = await import('@/store/config/mutations')
    mutations.setNewKey(state as never, { from: older, instance: { name: 'Hazel', apiUrl: HAZEL, endpointId: 'hazel' } } as never)
    mutations.setForgetKey(state as never, { from: 'hazel-before', to: 'hazel' })
    expect(state.instances).toMatchObject([{ name: 'Hazel', endpointId: 'hazel' }, { name: 'Workshop', notSame: ['hazel-before', 'hazel'] }])
    expect(state.instances[0]).not.toHaveProperty('notSame')
    sendStop(card(HAZEL, state.instances[1].notSame as string[]))
    await run(1900)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'denied' })
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual([])
  })

  it('only the connection says it is Hazel, and the address says nothing: it gets the stop within 1.5 s, and is not called stopped', async () => {
    onLocal('hazel', HAZEL)
    await askWhoTheSocketIs(HAZEL)
    w.silent = true
    sendStop(card(HAZEL, ['hazel']))
    await run(1600)
    expect(w.stops).toEqual(['hazel'])
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a stop of Hazel that is confirmed meanwhile does not settle the card', async () => {
    onLocal('hazel', HAZEL)
    let outcome = ''
    sendStop(card(HAZEL, ['hazel'])).then(o => { outcome = o })
    press()
    await run(1000)
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'hazel' })
    expect(outcome).not.toBe('stopped')
  })

  it.each([['is locked and will not say', 401], ['is another one', null]])('the printer at its address %s: the stop still goes there, and is not called stopped', async (_, locked) => {
    onLocal('oak', OAK)
    w.at[ELM] = 'elm'
    w.locked = locked
    sendStop(card(ELM, ['hazel']))
    await run(CANCEL_AFTER_MS + 1000)
    expect(new Set(w.stops)).toEqual(new Set(['elm']))
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: 'elm.local' })
  })

  it('without a word on who it is not: whom this page\'s socket named at the address still does not confirm a card', async () => {
    onLocal('hazel', HAZEL)
    await askWhoTheSocketIs(HAZEL)
    sendStop({ ...card(HAZEL, []), notSame: undefined })
    await run(FAIL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  describe('after a reload on another network, before the person has said which printer it is', () => {
    const reloaded = (more: Record<string, unknown>) => {
      account('hazel')
      onLocal(null, HAZEL)
      w.config.instances = [{ name: 'Workshop', apiUrl: HAZEL, active: true, ...more }]
      socket.connection = null
      Object.assign(w, { at: {}, socketOf: null, name: 'Workshop' })
    }

    it('the header\'s stop still goes by the key of the printer it was, over Muon3D, and that alone is not "Stopped Workshop"', async () => {
      reloaded({ stopId: 'hazel' })
      const outcome = press()
      await run(FAIL_AFTER_MS)
      expect(w.stops).toEqual(['hazel'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unsettled', printerName: 'Workshop' })
      await expect(outcome).resolves.toBe('failed')
      // Nobody else is there: the key stays for the next press.
      expect(w.dispatch).not.toHaveBeenCalled()
    })

    it('and so on the printer\'s own page while it is not open', async () => {
      reloaded({ stopId: 'hazel' })
      w.active = 'oak-1'
      w.route = { params: { printer: 'workshop' } }
      w.slugs.workshop = { kind: 'local', slug: 'workshop', instance: w.config.instances[0] }
      press()
      await run(FAIL_AFTER_MS)
      expect(w.stops).toEqual(['hazel'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unsettled' })
    })

    it('not once the person has said it is not that printer', async () => {
      reloaded({ stopId: 'hazel', notSame: ['hazel'] })
      press()
      await run(CANCEL_AFTER_MS)
      expect(w.stops).toEqual([])
      expect(stopState.phase).toBe('failed')
    })
  })

  // Oak was met at this address on another network. Here the address is Hazel's, the printer Workshop was saved for.
  describe('one address on two networks: the key kept from the other one', () => {
    // Not an address another test names: who first answered at one is remembered for as long as the page is open.
    const SHARED = 'http://shared.local'
    const entry = { name: 'Workshop', apiUrl: SHARED, active: true, stopId: 'oak' }
    const back = (socketOf: string | null = null) => {
      onLocal(null, SHARED, 'hazel')
      account('oak')
      w.config.instances = [{ ...entry }]
      Object.assign(w, { name: 'Workshop', socketOf })
      if (!socketOf) socket.connection = null
    }
    /** The key was only saved at the same address: Oak was never met at this one. */
    const guessing = () => { w.config.instances = [{ ...entry, stopGuess: true }] }
    const ownPage = () => {
      w.active = 'oak-1'
      w.route = { params: { printer: 'workshop' } }
      w.slugs.workshop = { kind: 'local', slug: 'workshop', instance: w.config.instances[0] }
      return press()
    }
    const places: Array<[string, () => Promise<unknown>]> = [
      ['the header', press],
      ['its own page, not open yet', ownPage],
      ['its card', () => sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak' })]
    ]

    const known: Array<[string, () => void]> = [
      ['found by this page', () => { w.lists.found = [{ aliases: ['shared.local'], endpointId: 'hazel', health: { checkedAt: Date.now() } }] }],
      ['listed by Muon3D', () => { Object.assign(w.lists, { cloud: [{ printerId: 'hazel', localAddrs: ['shared.local'] }], cloudAt: Date.now() }) }]
    ]
    const cases = places.flatMap(([place, pressed]) => known.map(([how, know]) => [place, how, pressed, know] as const))

    it.each(cases)('%s, Hazel already %s there: Hazel gets the stop, Oak does not, it is not called stopped, and the key goes', async (_, __, pressed, know) => {
      back()
      know()
      const outcome = pressed()
      await run(FAIL_AFTER_MS)
      expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: 'shared.local' })
      await expect(outcome).resolves.toBe('failed')
      await run(CANCEL_AFTER_MS)
      expect(w.stops).not.toContain('oak')
      expect(stopState.alsoSent).toBeNull()
      expect(w.dispatch).toHaveBeenCalledWith('config/relocateInstance', expect.objectContaining({ apiUrl: SHARED, sameAs: '', changes: { stopId: undefined } }))
    })

    it.each(places)('%s, nothing known of Hazel yet: both get the stop at once, Oak only once, it is not called stopped, and the key goes', async (_, pressed) => {
      back()
      pressed()
      await run(1)
      expect([...w.stops].sort()).toEqual(['hazel', 'oak'])
      // Said only once the address has named Hazel, and in time for the first word on this press.
      expect(stopState.alsoSent).toBeNull()
      await run(100)
      expect(stopState).toMatchObject({ phase: 'failed', alsoSent: 'oak' })
      await run(CANCEL_AFTER_MS + 1000)
      expect(stopState.alsoSent).toBe('oak')
      expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: 'shared.local' })
      expect(w.dispatch).toHaveBeenCalledWith('config/relocateInstance', expect.objectContaining({ apiUrl: SHARED, sameAs: '', changes: { stopId: undefined } }))
      // Known by now: Try again leaves Oak alone.
      w.stops.length = 0
      tryStopAgain()
      await run(CANCEL_AFTER_MS + 1000)
      expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      // Still so, whatever this press comes to. Another press starts without it.
      expect(stopState.alsoSent).toBe('oak')
      sendStop({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null })
      expect(stopState.alsoSent).toBeNull()
      await run(CANCEL_AFTER_MS + 1000)
    })

    // Workshop may have moved: then the key is its own, and Hazel only has its old address.
    it.each(places)('%s, the first stop by the key is lost and Hazel names herself: it goes by the key again until it is answered, then no more', async (_, pressed) => {
      back()
      w.losing = 1
      pressed()
      await run(100)
      expect(w.stops).toEqual(['hazel'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      await run(400)
      expect(w.stops).toContain('oak')
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
    })

    it.each(places)('%s, no stop by the key is ever answered: not settled, and Try again goes by the key again, until it is answered', async (_, pressed) => {
      back()
      w.losing = Infinity
      pressed()
      await run(CANCEL_AFTER_MS + 1000)
      expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', trying: false, alsoSent: 'oak' })
      // Not even what this page knows by now holds it back.
      w.lists.found = [{ aliases: ['shared.local'], endpointId: 'hazel', health: { checkedAt: Date.now() } }]
      w.losing = 0
      tryStopAgain()
      await run(1)
      expect(w.stops).toContain('oak')
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      w.stops.length = 0
      tryStopAgain()
      await run(CANCEL_AFTER_MS + 1000)
      expect(new Set(w.stops)).toEqual(new Set(['hazel']))
    })

    it.each(places)('%s, Oak refuses the stop the only way there is, and Hazel is there: that is an answer, so Oak is asked no more, nor on Try again', async (_, pressed) => {
      back()
      w.refuses = 'muon3d'
      pressed()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.refusals).toBe(1)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: null })
      tryStopAgain()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.refusals).toBe(1)
    })

    it.each(places)('%s, Oak refuses it one way and it is lost on the other: that one goes on', async (_, pressed) => {
      back()
      w.held.add('oak')
      Object.assign(w, { refuses: 'held', losing: 2 })
      pressed()
      await run(400)
      expect(w.refusals).toBe(1)
      expect(w.stops).not.toContain('oak')
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      expect(w.refusals).toBe(1)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
    })

    it('Oak refuses it one way and takes it on the other, with nobody at the address: the refusal is not what is said', async () => {
      back()
      w.at = {}
      w.held.add('oak')
      Object.assign(w, { refuses: 'held', losing: 1 })
      press()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).toEqual(['oak'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unsettled' })
    })

    describe('a new press, after one that Oak never answered', () => {
      /** No stop by the key was answered, and Hazel is known by now: the entry no longer keeps the key. */
      const unansweredBefore = async (changes: object = {}) => {
        back()
        w.losing = Infinity
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).not.toContain('oak')
        w.stops.length = 0
        w.config.instances = [{ ...w.config.instances[0], stopId: undefined, ...changes }]
        w.lists.found = [{ aliases: ['shared.local'], endpointId: 'hazel', health: { checkedAt: Date.now() } }]
      }
      /** A press for one of the saved entries. */
      const again: Array<[string, (nth?: number) => Promise<unknown>]> = [
        ['the header', (nth = 0) => {
          w.config.instances.forEach((i, n) => { i.active = n === nth })
          return press()
        }],
        ['its own page, not open yet', (nth = 0) => {
          w.active = 'oak-1'
          w.route = { params: { printer: 'workshop' } }
          w.slugs.workshop = { kind: 'local', slug: 'workshop', instance: w.config.instances[nth] }
          return press()
        }],
        ['its card', (nth = 0) => sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, entry: w.config.instances[nth] })]
      ]

      it.each(again)('%s of another entry saved at the same address: Oak gets nothing, and still does for the first one', async (_, pressed) => {
        await unansweredBefore()
        w.config.instances.push({ name: 'Garage', apiUrl: SHARED, active: false })
        w.losing = 0
        pressed(1)
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel']))
        expect(stopState.alsoSent).toBeNull()
        tryStopAgain()
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).not.toContain('oak')
        pressed(0)
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      })

      it('both entries pressed within a second and Garage confirms: Workshop is still tried by its own key, and nothing more goes to the address', async () => {
        back()
        w.losing = Infinity
        const [workshop] = w.config.instances
        sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak', entry: workshop })
        await run(500)
        workshop.active = false
        w.config.instances.push({ name: 'Garage', apiUrl: SHARED, active: true })
        socket.connection = { readyState: 1 }
        Object.assign(w, { name: 'Garage', socketOf: 'hazel', names: { hazel: 'Garage' } })
        press()
        await run(100)
        expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Garage' })
        const sentBefore = w.stops.length
        await run(3400)
        w.losing = 0
        await run(1300)
        expect(w.stops.slice(sentBefore)).toEqual(['oak'])
        expect(stopState.phase).toBe('stopped')
      })

      it('the card of the first entry keeps its "NOT stopped" when only the second one is confirmed', async () => {
        await unansweredBefore()
        const [workshop] = w.config.instances
        Vue.set(stopMarks.failed, 'workshop', { id: null, apiUrl: SHARED, name: 'Workshop', store: null, entry: workshop })
        workshop.active = false
        w.config.instances.push({ name: 'Garage', apiUrl: SHARED, active: true })
        socket.connection = { readyState: 1 }
        Object.assign(w, { name: 'Garage', socketOf: 'hazel', names: { hazel: 'Garage' } })
        press()
        await run(100)
        expect(stopState.phase).toBe('stopped')
        expect(stopMarks.failed).toHaveProperty('workshop')
        Vue.delete(stopMarks.failed, 'workshop')
      })

      it('the entry was removed, and one like it saved again: Oak gets nothing, nor on Try again', async () => {
        await unansweredBefore()
        w.losing = 0
        w.config.instances = [{ name: 'Workshop', apiUrl: SHARED, active: true }]
        tryStopAgain()
        await run(CANCEL_AFTER_MS + 1000)
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      })

      it('two printers may have been stopped too, and only one has a name here: the other is not left out', async () => {
        await unansweredBefore({ stopId: 'hazel' })
        // Now a third one has the address.
        w.at[SHARED] = 'elm'
        w.held.add('hazel')
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).toContain('hazel')
        expect(stopState).toMatchObject({ phase: 'failed', alsoSent: 'oak and another printer' })
      })

      it.each(again)('%s: goes by the key again, at once, until it is answered', async (_, pressed) => {
        await unansweredBefore()
        w.losing = 0
        pressed()
        await run(1)
        expect([...w.stops].sort()).toEqual(['hazel', 'oak'])
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
        w.stops.length = 0
        pressed()
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel']))
        expect(stopState.alsoSent).toBeNull()
      })

      it.each(again)('%s: not once the person has said it is not Oak', async (_, pressed) => {
        await unansweredBefore({ notSame: ['oak'] })
        w.losing = 0
        pressed()
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      })

      it('the entry keeps Hazel by now, and the address says it is Hazel: a kept key proves nothing, though both have stopped', async () => {
        await unansweredBefore({ stopId: 'hazel' })
        press()
        await run(1000)
        expect(w.stops).toContain('hazel')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
        w.losing = 0
        await run(1300)
        expect(w.stops).toContain('oak')
        await run(CANCEL_AFTER_MS)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      })

      it('the open connection takes the stop, and never says who it is: not called stopped until Oak has stopped too', async () => {
        await unansweredBefore()
        socket.connection = { readyState: 1 }
        Object.assign(w, { socketOf: 'hazel', mute: true, names: { hazel: 'Workshop' } })
        press()
        await run(3000)
        expect(w.stops).toContain('hazel')
        expect(w.stops).not.toContain('oak')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', silentOther: false })
        w.losing = 0
        await run(2500)
        expect(w.stops).toContain('oak')
        expect(stopState.phase).toBe('stopped')
      })

      describe('the connection open at the press takes the stop and has said it is Hazel, by the entry\'s own name', () => {
        const pressOpen = async (before = true) => {
          await unansweredBefore()
          w.names.hazel = 'Workshop'
          socket.connection = { readyState: 1 }
          w.socketOf = 'hazel'
          if (before) await askWhoTheSocketIs(SHARED)
          const outcome = press()
          await run(100)
          return outcome
        }

        it.each([['before the press', true], ['during it', false]])('%s: stopped, and that Oak has not answered is said beside it, until it has', async (_, before) => {
          await expect(pressOpen(before)).resolves.toBe('stopped')
          expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Workshop', silentOther: true, mayDeny: true, alsoSent: null })
          const hazel = w.stops.filter(s => s === 'hazel').length
          // Back after its restart: the stop is over for it, and Oak is still tried.
          socket.connection = { readyState: 1 }
          await run(2400)
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: true })
          expect(w.stops).not.toContain('oak')
          w.losing = 0
          await run(1300)
          expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
          expect(w.stops.filter(s => s === 'hazel')).toHaveLength(hazel)
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: false, alsoSent: 'oak' })
        })

        it('the entry keeps Hazel\'s key as well: no stop goes to Hazel by it once Hazel has stopped', async () => {
          await unansweredBefore({ stopId: 'hazel' })
          account('oak', 'hazel')
          w.names.hazel = 'Workshop'
          socket.connection = { readyState: 1 }
          w.socketOf = 'hazel'
          press()
          await run(100)
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: true })
          const hazel = w.stops.filter(s => s === 'hazel').length
          w.losing = 0
          await run(CANCEL_AFTER_MS + 1000)
          expect(w.stops.filter(s => s === 'hazel')).toHaveLength(hazel)
          expect(w.stops).toContain('oak')
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: false })
        })

        it('Oak never answers: it still says so once the time is over, and never that Oak stopped', async () => {
          await pressOpen()
          await run(CANCEL_AFTER_MS + 1000)
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: true, mayDeny: true, alsoSent: null })
          expect(w.stops).not.toContain('oak')
        })

        it('put away, it does not come back when Oak answers', async () => {
          await pressOpen()
          dismissStop()
          w.losing = 0
          await run(CANCEL_AFTER_MS + 1000)
          expect(w.stops).toContain('oak')
          expect(stopState.phase).toBe('idle')
        })

        it.each([['while Oak is still tried', 0], ['after the time is over', CANCEL_AFTER_MS + 1000]])('"The other one isn\'t my printer" %s: kept with this very entry, Oak gets nothing more, and the next press is simply stopped', async (_, later) => {
          await pressOpen()
          w.config.instances.push({ name: 'Garage', apiUrl: SHARED, active: false })
          const [workshop] = w.config.instances
          await run(later)
          w.dispatch.mockClear()
          stopNotMine()
          expect(w.dispatch).toHaveBeenCalledWith('config/relocateInstance', expect.objectContaining({ entry: workshop, changes: { notSame: ['oak'] } }))
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: false })
          workshop.notSame = ['oak']
          w.losing = 0
          await run(CANCEL_AFTER_MS + 1000)
          press()
          await run(CANCEL_AFTER_MS + 1000)
          expect(w.stops).not.toContain('oak')
          expect(stopState).toMatchObject({ phase: 'stopped', silentOther: false, alsoSent: null })
        })
      })

      it('on the no-access screen, the refusal naming Hazel: Oak gets it too, and it is not called stopped before Oak has', async () => {
        await unansweredBefore()
        localSession.refused = { apiUrl: SHARED, printerId: 'hazel' }
        press()
        await run(1000)
        expect(w.stops).toContain('hazel')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
        w.losing = 0
        await run(1300)
        expect(w.stops).toContain('oak')
        expect(stopState.phase).toBe('stopped')
      })

      it('the page is open on Hazel, who has said so: Oak gets it too', async () => {
        await unansweredBefore()
        localSession.instance = { name: '', apiUrl: SHARED, socketUrl: '', active: true, learnedId: 'hazel' } as never
        press()
        await run(1000)
        expect(w.stops).toContain('hazel')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
        w.losing = 0
        await run(1300)
        expect(w.stops).toContain('oak')
        expect(stopState.phase).toBe('stopped')
      })

      // Row 21b and the kept keys together: the page's own id, somebody else at the address, and Oak, never answered.
      describe('the page is open on Hazel, and a third printer that is known here named itself last at the address', () => {
        const pineLast = async (...known: string[]) => {
          await unansweredBefore()
          account('oak', 'pine', ...known)
          localSession.instance = { name: 'Workshop', apiUrl: SHARED, socketUrl: '', active: true, learnedId: 'hazel' } as never
          noteAnotherThere(SHARED, 'pine')
          w.at[SHARED] = 'pine'
        }

        it('Hazel and Oak get it by their keys at once, the one at the address gets nothing, and it is "Stopped" once both have', async () => {
          await pineLast('hazel')
          w.losing = 0
          press()
          await run(1)
          expect([...w.stops].sort()).toEqual(['hazel', 'oak'])
          await run(ASKS_FOR_MS + 100)
          expect([...w.stops].sort()).toEqual(['hazel', 'oak'])
          expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Workshop', alsoSent: 'oak' })
        })

        it('Hazel stops by her key and Oak is silent: not confirmed, and never that it was sent to the address', async () => {
          await pineLast('hazel')
          delete w.at[SHARED]
          w.losing = 0
          // Oak has no way but the one on which nothing comes back.
          account('pine', 'hazel')
          w.held.add('oak')
          w.frozen = new Set(['held'])
          press()
          await run(FAIL_AFTER_MS + 100)
          expect(w.stops).toContain('hazel')
          expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', sentTo: '' })
        })

        it('the address is silent: nothing goes there, until it says it is Hazel, also after the time of an ordinary press', async () => {
          await pineLast('hazel')
          delete w.at[SHARED]
          press()
          await run(CANCEL_AFTER_MS + 500)
          expect(w.stops).toEqual([])
          expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
          w.at[SHARED] = 'hazel'
          await run(1300)
          expect(w.stops).toContain('hazel')
          expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
          w.losing = 0
          await run(1300)
          expect(w.stops).toContain('oak')
          expect(stopState.phase).toBe('stopped')
        })

        it('Hazel has no way but the address, and Oak was tried: not said that nothing was sent', async () => {
          await pineLast()
          press()
          await run(FAIL_AFTER_MS + 100)
          expect(w.stops).toEqual([])
          expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', nothingSent: false, there: 'pine' })
        })

        it('it is Oak itself that is there: Oak gets it at the address, once, and Workshop is not called stopped', async () => {
          await pineLast()
          w.lists.found = []
          noteAnotherThere(SHARED, 'oak')
          w.at[SHARED] = 'oak'
          press()
          await run(ASKS_FOR_MS + 100)
          expect(w.stops).toEqual(['oak'])
          expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', printerName: 'Workshop', alsoSent: 'oak' })
        })

        it('the open connection names Oak: that is what the page shows, so it gets the stop at once, is not closed, and nothing is called stopped', async () => {
          await pineLast()
          noteAnotherThere(SHARED, 'oak')
          w.at[SHARED] = 'oak'
          socket.connection = { readyState: 1 }
          w.socketOf = 'oak'
          await askWhoTheSocketIs(SHARED)
          press()
          expect(w.stops).toContain('oak')
          await run(CANCEL_AFTER_MS + 100)
          expect(socket.close).not.toHaveBeenCalled()
          expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true, newKnown: true, newName: 'oak' })
        })
      })

      it('the page is open on Hazel by the entry itself, which has no key: Oak gets it too', async () => {
        await unansweredBefore()
        localSession.instance = { ...w.config.instances[0], socketUrl: '', active: true, endpointId: 'hazel' } as never
        w.losing = 0
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel', 'oak']))
      })

      it('another printer at another address: Oak gets nothing', async () => {
        await unansweredBefore()
        w.losing = 0
        w.at['http://aspen.local'] = 'aspen'
        sendStop({ id: null, apiUrl: 'http://aspen.local', name: 'Aspen', store: null })
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['aspen']))
        expect(stopState.alsoSent).toBeNull()
      })
    })

    it.each([
      ['it is not known to be at the address: not said of Workshop', 'unknown', 'unconfirmed'],
      ['it says it is at the address: said of Workshop', 'this', 'refused']
    ] as const)('nothing left for the address, and Oak refuses. %s', async (_, who, why) => {
      useStopRoutes({ ...stopRoutes, whoIsAt: async () => ({ who }), ways: () => [{ send: async () => 'refused' as const, also: true }] })
      sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak' })
      await run(CANCEL_AFTER_MS + 1000)
      expect(stopState).toMatchObject({ phase: 'failed', why, alsoSent: null })
    })

    describe('a mark on the card of an entry without an id, once that entry\'s own press is confirmed (KAN-14344)', () => {
      /** Pressed on Workshop's card, not confirmed, and marked so. Then the printer is there, and the connection is open to it. */
      const markedThenBack = async () => {
        back()
        w.names.hazel = 'Workshop'
        w.losing = Infinity
        const target = openPrinter(store as never)!
        sendStop(target)
        await run(CANCEL_AFTER_MS + 1000)
        expect(target.entry).toBe(w.config.instances[0])
        stopMarks.failed = { workshop: target }
        w.losing = 0
        w.socketOf = 'hazel'
        socket.connection = { readyState: 1 }
        await askWhoTheSocketIs(SHARED)
      }
      afterEach(() => { stopMarks.failed = {} })

      it('by Try again, which goes by the entry\'s mark: it goes', async () => {
        await markedThenBack()
        expect(stopShown()?.entry).toMatch(/^mark /)
        const outcome = tryStopAgain()
        await run(1000)
        await expect(outcome).resolves.toBe('stopped')
        expect(Object.keys(stopMarks.failed)).toEqual([])
      })

      it('by the header, where the list of saved printers was read anew: it goes', async () => {
        await markedThenBack()
        w.config.instances = w.config.instances.map(i => ({ ...i }))
        const outcome = press()
        await run(1000)
        await expect(outcome).resolves.toBe('stopped')
        expect(Object.keys(stopMarks.failed)).toEqual([])
      })

      it('two entries of one printer: only the mark of the one that was pressed goes', async () => {
        await markedThenBack()
        const other = { name: 'Workshop', ownName: 'Garage', apiUrl: SHARED, active: false }
        w.config.instances.push(other)
        stopMarks.failed.garage = { id: null, apiUrl: SHARED, name: 'Garage', store: null, entry: other }
        for (const again of [tryStopAgain, press]) {
          again()
          await run(CANCEL_AFTER_MS + 1000)
          expect(Object.keys(stopMarks.failed)).toEqual(['garage'])
        }
      })
    })

    describe('on the no-access screen, with an entry saved there', () => {
      const refusedHere = () => { localSession.refused = { apiUrl: SHARED, printerId: null } }

      it('who is there is not known yet: the address and Oak get the stop at once, and it is not called stopped', async () => {
        back()
        refusedHere()
        press()
        await run(1)
        expect([...w.stops].sort()).toEqual(['hazel', 'oak'])
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      })

      it('the entry has a key of its own: nothing else is added', async () => {
        back()
        w.config.instances = [{ name: 'Workshop', apiUrl: SHARED, active: true, endpointId: 'hazel', stopId: 'oak' }]
        refusedHere()
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      })

      it('the person said the entry is not Hazel, who is there: the page is on Hazel, and the stop still goes', async () => {
        back()
        w.config.instances = [{ name: 'Workshop', apiUrl: SHARED, active: true, notSame: ['hazel'] }]
        refusedHere()
        press()
        await run(1)
        expect(w.stops).toEqual(['hazel'])
      })
    })

    it('a guess that was sent and lost goes on too, once Hazel names herself', async () => {
      back()
      guessing()
      w.at[SHARED] = 'oak'
      w.losing = 2
      press()
      await run(500)
      expect(w.losing).toBe(0)
      // Another one has the address from here on.
      w.at[SHARED] = 'hazel'
      w.stops.length = 0
      await run(1500)
      expect(w.stops).toContain('oak')
    })

    it.each([
      ['calls itself Workshop: called stopped once Oak has stopped too', 'Workshop', 'stopped'],
      ['calls itself Hazel: Workshop is never called stopped (KAN-14192)', 'Hazel', 'failed']
    ])('the connection comes back, and the printer that stops on it %s', async (_, calls, phase) => {
      back()
      w.names.hazel = calls
      w.losing = Infinity
      press()
      await run(100)
      socket.connection = { readyState: 1 }
      w.socketOf = 'hazel'
      await run(1000)
      expect(w.stops).toContain('hazel')
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      w.losing = 0
      await run(1300)
      expect(w.stops).toContain('oak')
      expect(stopState).toMatchObject({ phase, alsoSent: 'oak' })
    })

    it('the address names Hazel only when it is asked again: said from then on', async () => {
      back()
      w.silent = true
      press()
      await run(1600)
      expect(new Set(w.stops)).toEqual(new Set(['hazel', 'oak']))
      expect(stopState.alsoSent).toBeNull()
      w.silent = false
      await run(CANCEL_AFTER_MS)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
    })

    it.each<[string, Array<{ id: string, name: string }>, string]>([
      ['by the name and serial its account has', [{ id: 'oak', name: 'muon-oak-1a2b' }], 'Oak · 1A2B'],
      ['without a name where nothing here knows one', [], ''],
      ['without a name where it is the one of the printer that was meant', [{ id: 'oak', name: 'Workshop' }], '']
    ])('Oak may have been stopped too: said %s', async (_, printers, name) => {
      back()
      cloudState.printers = printers as never
      w.held.add('oak')
      press()
      await run(FAIL_AFTER_MS)
      expect(new Set(w.stops)).toEqual(new Set(['hazel', 'oak']))
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: name })
    })

    it.each(places)('%s, where the address stays silent: Oak gets the stop by its key at once, not after the question', async (_, pressed) => {
      back()
      Object.assign(w, { at: {}, silent: true })
      // Found here once, before the network changed: that is not knowing.
      w.lists.found = [{ aliases: ['shared.local'], endpointId: 'hazel', health: { checkedAt: Date.now() - 10 * 60_000 } }]
      pressed()
      await run(1)
      expect(w.stops).toEqual(['oak'])
      await run(FAIL_AFTER_MS)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unsettled', alsoSent: null })
    })

    const guesses: typeof places = [
      ...places.slice(0, 2),
      ['its card', () => sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak', alsoGuess: true })]
    ]
    it.each(guesses)('%s, a guess, and the address says nothing: Oak gets none, and the address gets its own at once', async (_, pressed) => {
      back()
      guessing()
      w.silent = true
      pressed()
      await run(1)
      expect(w.stops).toEqual(['hazel'])
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).not.toContain('oak')
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    })

    it.each(guesses)('%s, a guess, and the address names exactly Oak: it goes by the key too, and that proves nothing', async (_, pressed) => {
      back()
      guessing()
      w.at[SHARED] = 'oak'
      pressed()
      await run(1)
      expect(w.stops).toEqual(['oak'])
      await run(100)
      expect(w.stops).toEqual(['oak', 'oak'])
      await run(CANCEL_AFTER_MS + 1000)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    })

    it.each(guesses)('%s, a guess, and Hazel is there: the address gets the stop at once, Oak gets none', async (_, pressed) => {
      back()
      guessing()
      pressed()
      await run(1)
      expect(w.stops).toEqual(['hazel'])
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).not.toContain('oak')
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    })

    describe('a guess, where the address names nobody, and Oak was the last to name itself there on this network', () => {
      it.each(guesses)('%s, a silent address: it gets the stop at once, Oak gets it by the key within 1.5 s, and nothing is called stopped', async (_, pressed) => {
        back()
        guessing()
        w.silent = true
        noteSeen('oak', SHARED)
        pressed()
        await run(1)
        expect(w.stops).toEqual(['hazel'])
        await run(1599)
        expect(w.stops).toContain('oak')
        await run(CANCEL_AFTER_MS)
        expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      })

      it('behind a login: Oak gets it by the key as soon as the address has refused to say', async () => {
        back()
        guessing()
        Object.assign(w, { at: {}, locked: 401 })
        noteSeen('oak', SHARED)
        press()
        await run(200)
        expect(w.stops).toEqual(['oak'])
        await run(CANCEL_AFTER_MS)
        expect(stopState).toMatchObject({ phase: 'failed', alsoSent: 'oak' })
      })

      it.each<Deed>([
        ['Hazel has named herself there since', () => noteSeen('hazel', SHARED)],
        ['somebody else has, without a key', () => noteAnotherThere(SHARED)],
        ['the network has changed since', () => { window.dispatchEvent(new Event('online')) }],
        ['Hazel names herself there in this press', () => { w.silent = false }],
        ['the person said the entry is not Oak', () => { w.config.instances[0].notSame = ['oak'] }],
        // Its address is asked first then, as Oak was the last to name itself there (row 21b): Hazel gets hers by her key.
        ['the entry has a key of its own', () => { w.config.instances[0].endpointId = 'hazel'; account('oak', 'hazel') }]
      ])('not where %s', async (_, but) => {
        back()
        guessing()
        w.silent = true
        noteSeen('oak', SHARED)
        but()
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).toContain('hazel')
        expect(w.stops).not.toContain('oak')
      })

      /** Many more than one press sends: `sent` says how many have left by the key. */
      const MANY = 1000
      const sent = () => MANY - w.losing
      /** The address is silent, and the first stop by the key is lost. */
      const firstLost = async (pressed: () => unknown = press) => {
        back()
        guessing()
        Object.assign(w, { silent: true, losing: MANY })
        noteSeen('oak', SHARED)
        pressed()
        await run(1600)
        expect(sent()).toBe(1)
      }

      it.each(guesses)('%s, the first one is lost and the address stays silent: Oak is asked for again, and gets the next', async (_, pressed) => {
        await firstLost(pressed)
        w.losing = 0
        await run(1600)
        expect(w.stops).not.toContain('oak')
        await run(300)
        expect(w.stops.filter(s => s === 'oak')).toHaveLength(1)
      })

      it.each(guesses)('%s, the first one is lost, then Hazel names herself: nothing more goes to Oak, and that it may have been stopped is still said', async (_, pressed) => {
        await firstLost(pressed)
        w.silent = false
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(1)
        expect(w.stops).toContain('hazel')
        expect(w.stops).not.toContain('oak')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: 'oak' })
      })

      it.each<Deed>([
        ['the person said the entry is not Oak', () => { w.config.instances[0].notSame = ['oak'] }],
        ['somebody else without a key has named themselves there', () => noteAnotherThere(SHARED)],
        ['the network has changed', () => { window.dispatchEvent(new Event('online')) }]
      ])('the first one is lost, and %s: nothing more goes to Oak', async (_, but) => {
        await firstLost()
        but()
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(1)
      })

      it('Hazel names herself while the way to Oak is still being opened: nothing leaves on it', async () => {
        back()
        guessing()
        Object.assign(w, { silent: true, losing: MANY, dial: { muon3d: 1500 } })
        noteSeen('oak', SHARED)
        press()
        await run(1700)
        w.silent = false
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(0)
      })

      const next: Array<[string, () => unknown]> = [['the header', press], ['its own page, not open yet', ownPage], ['Try again', tryStopAgain]]
      it.each(next)('%s, after a press whose stop by the key was never answered: it starts again, nothing to Oak before the address had its 1.5 s', async (_, pressed) => {
        await firstLost()
        await run(CANCEL_AFTER_MS)
        w.losing = MANY
        pressed()
        await run(1400)
        expect(sent()).toBe(0)
        await run(200)
        expect(sent()).toBe(1)
      })

      it.each(next)('%s, after such a press, and the address answers by now: nothing to Oak at all', async (_, pressed) => {
        await firstLost()
        await run(CANCEL_AFTER_MS)
        Object.assign(w, { silent: false, losing: MANY })
        pressed()
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(0)
      })

      it('the first one is lost, then the address names exactly Oak: it is the one that was meant, and goes on when Hazel names herself', async () => {
        await firstLost()
        Object.assign(w, { silent: false })
        w.at[SHARED] = 'oak'
        await run(700)
        const named = sent()
        expect(named).toBeGreaterThan(1)
        w.at[SHARED] = 'hazel'
        await run(1500)
        expect(sent()).toBeGreaterThan(named)
      })

      it('Hazel names herself first, and then the address names exactly Oak in the same press: it goes to Oak again', async () => {
        await firstLost()
        w.silent = false
        await run(1000)
        expect(sent()).toBe(1)
        w.at[SHARED] = 'oak'
        await run(3000)
        expect(sent()).toBeGreaterThan(1)
      })

      /** Asking for Oak throws from here on. */
      const breakCheck = () => {
        const { whoIsAt } = stopRoutes
        const broken = [
          vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ }),
          vi.spyOn(stopRoutes, 'whoIsAt').mockImplementation((address, id) => {
            if (id === 'oak') throw new Error('broken')
            return whoIsAt(address, id)
          })
        ]
        return () => { for (const spy of broken) spy.mockRestore() }
      }

      it.each([['only a guess: nothing goes to Oak', true, 0], ['the entry\'s own: it goes to Oak at once', false, 1]])('the check of a key throws, %s, and the address gets its own at once', async (_, guess, first) => {
        const mend = breakCheck()
        back()
        if (guess) guessing()
        Object.assign(w, { silent: true, losing: MANY })
        noteSeen('oak', SHARED)
        press()
        await run(1)
        expect(w.stops).toEqual(['hazel'])
        expect(sent()).toBe(first)
        await run(CANCEL_AFTER_MS + 1000)
        if (guess) expect(sent()).toBe(0)
        // The address was tried again all the while.
        expect(w.stops.length).toBeGreaterThan(1)
        mend()
      })

      describe('the address had named exactly Oak, and no stop by the key was answered', () => {
        const namedAndLost = async () => {
          back()
          guessing()
          Object.assign(w, { losing: MANY, deaf: true })
          w.at[SHARED] = 'oak'
          press()
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBeGreaterThan(1)
          w.at[SHARED] = 'hazel'
          Object.assign(w, { losing: MANY, deaf: false })
        }

        it.each(next)('%s, with Hazel there by now: it goes to Oak again, at once', async (_, pressed) => {
          await namedAndLost()
          pressed()
          await run(1)
          expect(sent()).toBe(1)
        })

        it.each(next)('%s, though the check throws: it goes to Oak all the same', async (_, pressed) => {
          await namedAndLost()
          const mend = breakCheck()
          pressed()
          await run(1)
          expect(sent()).toBe(1)
          await run(CANCEL_AFTER_MS + 1000)
          mend()
        })

        it.each(next)('%s, more than two minutes after that press, with Hazel there by now: nothing to Oak', async (_, pressed) => {
          await namedAndLost()
          await run(2 * 60_000)
          pressed()
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBe(0)
        })

        it('more than two minutes after that press, and the address is silent: only a guess again, after its 1.5 s', async () => {
          await namedAndLost()
          await run(2 * 60_000)
          w.silent = true
          press()
          await run(1400)
          expect(sent()).toBe(0)
          await run(200)
          expect(sent()).toBe(1)
        })

        it.each(next)('%s, on another network by now: nothing to Oak', async (_, pressed) => {
          await namedAndLost()
          window.dispatchEvent(new Event('online'))
          pressed()
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBe(0)
        })

        it('the two minutes run out while a new press still tries: nothing more goes to Oak', async () => {
          // It was pressed this long ago.
          await namedAndLost()
          await run(2 * 60_000 - (CANCEL_AFTER_MS + 1000) - 1000)
          press()
          await run(950)
          const inTime = sent()
          expect(inTime).toBeGreaterThan(1)
          await run(CANCEL_AFTER_MS)
          expect(sent()).toBe(inTime)
        })

        it('the network changes while a new press still tries: nothing more goes to Oak', async () => {
          await namedAndLost()
          press()
          await run(500)
          const before = sent()
          expect(before).toBeGreaterThan(0)
          window.dispatchEvent(new Event('online'))
          await run(CANCEL_AFTER_MS)
          expect(sent()).toBe(before)
        })

        /** Oak's own card, over the address of its own: only that press's stop gets there. */
        const pressOak = async () => {
          w.at[OAK] = 'oak'
          const outcome = sendStop({ id: 'oak', apiUrl: OAK, name: 'Oak', store: null })
          await run(200)
          return outcome
        }

        it.each(next.slice(0, 2))('%s, after Oak was stopped from its own card: what it prints since is left alone', async (_, pressed) => {
          await namedAndLost()
          await expect(pressOak()).resolves.toBe('stopped')
          Object.assign(w, { stops: [], losing: MANY })
          pressed()
          await run(CANCEL_AFTER_MS + 1000)
          expect(w.stops).toContain('hazel')
          expect(w.stops).not.toContain('oak')
          expect(sent()).toBe(0)
        })

        it('Oak is stopped from its own card while a press for Workshop still tries it: that ends', async () => {
          await namedAndLost()
          press()
          await run(500)
          expect(sent()).toBeGreaterThan(0)
          await expect(pressOak()).resolves.toBe('stopped')
          const before = sent()
          await run(CANCEL_AFTER_MS)
          expect(sent()).toBe(before)
        })

        it.each(next.slice(0, 2))('%s, after a press on Oak\'s own card that was not confirmed: it still goes to Oak, at once', async (_, pressed) => {
          await namedAndLost()
          const outcome = sendStop({ id: 'oak', apiUrl: '', name: 'Oak', store: null })
          await run(CANCEL_AFTER_MS + 1000)
          await expect(outcome).resolves.toBe('failed')
          w.losing = MANY
          pressed()
          await run(1)
          expect(sent()).toBe(1)
        })

        it('the open connection of another printer takes a stop without saying who it is, and only the address names Oak: it still goes to Oak, at once', async () => {
          await namedAndLost()
          const [workshop] = w.config.instances
          workshop.active = false
          w.config.instances.push(saved('hazel', HAZEL, true))
          w.config.apiUrl = HAZEL
          socket.connection = { readyState: 1 }
          Object.assign(w, { baseURL: HAZEL, socketOf: 'hazel', mute: true, deaf: true })
          w.at[HAZEL] = 'oak'
          press()
          await run(CANCEL_AFTER_MS + 1000)
          expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere' })
          socket.connection = null
          Object.assign(w, { socketOf: null, mute: false, deaf: false, losing: MANY })
          sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak', alsoGuess: true, entry: workshop })
          await run(1)
          expect(sent()).toBe(1)
        })

        it('two entries remember Oak, and Oak is stopped from its own card: both forget it', async () => {
          back()
          guessing()
          w.config.instances.push({ ...entry, name: 'Garage', active: false, stopGuess: true })
          const both = () => w.config.instances.map(i => sendStop({ id: null, apiUrl: SHARED, name: String(i.name), store: null, alsoBy: 'oak', alsoGuess: true, entry: i }))
          Object.assign(w, { losing: MANY, deaf: true })
          w.at[SHARED] = 'oak'
          both()
          await run(CANCEL_AFTER_MS + 1000)
          w.at[SHARED] = 'hazel'
          Object.assign(w, { losing: MANY, deaf: false })
          both()
          await run(1)
          expect(sent()).toBe(2)
          await run(CANCEL_AFTER_MS + 1000)
          await expect(pressOak()).resolves.toBe('stopped')
          w.losing = MANY
          both()
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBe(0)
        })

        it.each<Deed>([
          ['has come back since', () => noteRestarted('oak')],
          ['was seen down since on its card, and is ready again', () => {
            noteReading('oak', 'klipper shutdown', Date.now())
            noteReading('oak', 'printing', Date.now())
          }]
        ])('Oak %s: nothing to Oak', async (_, known) => {
          await namedAndLost()
          known()
          press()
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBe(0)
        })

        it.each([['is only seen printing on its card', 'printing'], ['has a card that cannot tell what Klipper does, and is seen printing', 'klipper unknown'], ['is seen starting up on its card, and then printing', 'klipper startup']])('Oak %s: that is no restart, and it goes to Oak again', async (_, first) => {
          await namedAndLost()
          noteReading('oak', first, Date.now())
          noteReading('oak', 'printing', Date.now())
          press()
          await run(1)
          expect(sent()).toBe(1)
        })

        it.each<TimedDeed>([
          ['ready, and nothing else: it goes to Oak again', 1, () => noteKlipperReady()],
          ['a shutdown, and then ready: nothing to Oak', 0, () => { noteKlipperShutdown(); noteKlipperReady() }],
          ['a shutdown, and only another connection says ready: it goes to Oak again', 1, () => {
            noteKlipperShutdown()
            socket.connection = { readyState: 1 }
            noteKlipperReady()
          }]
        ])('the open connection is to Oak, and tells of %s', async (_, goes, told) => {
          await namedAndLost()
          socket.connection = { readyState: 1 }
          w.socketOf = 'oak'
          await askWhoTheSocketIs(OAK)
          told()
          socket.connection = null
          press()
          await run(1)
          expect(sent()).toBe(goes)
          if (goes) return
          await run(CANCEL_AFTER_MS + 1000)
          expect(sent()).toBe(0)
        })
      })
    })

    describe('the address named exactly Oak, and no stop by the key was answered: whether the next press goes to Oak', () => {
      const MANY = 1000
      const sent = () => MANY - w.losing
      /** Hazel has the address from now on. */
      const thenHazel = async (pressed: () => unknown) => {
        w.at[SHARED] = 'hazel'
        w.frozen.clear()
        socket.connection = null
        Object.assign(w, { socketOf: null, mute: false })
        Object.assign(w, { stops: [], losing: MANY, silent: false, deaf: false })
        pressed()
        await run(1)
      }

      it.each<Press>([['the header', press], ['its own page, not open yet', ownPage], ['Try again', tryStopAgain]])('not confirmed, and %s leaves Oak alone', async (_, pressed) => {
        back()
        guessing()
        w.losing = MANY
        w.at[SHARED] = 'oak'
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).toContain('oak')
        expect(sent()).toBeGreaterThan(1)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
        await thenHazel(pressed)
        await run(CANCEL_AFTER_MS + 1000)
        expect(w.stops).toContain('hazel')
        expect(sent()).toBe(0)
      })

      it('Hazel names herself after that: the press goes on to Oak, and the next one leaves Oak alone', async () => {
        back()
        guessing()
        w.losing = MANY
        w.at[SHARED] = 'oak'
        press()
        await run(500)
        const before = sent()
        w.at[SHARED] = 'hazel'
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBeGreaterThan(before)
        await thenHazel(press)
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(0)
      })

      it('it took the stop first, and named Oak only later in the press: the next one leaves Oak alone', async () => {
        back()
        guessing()
        Object.assign(w, { losing: MANY, silent: true })
        w.at[SHARED] = 'oak'
        press()
        await run(100)
        expect(w.stops).toEqual(['oak'])
        // No later stop there is answered.
        w.frozen.add('http')
        await run(1500)
        w.silent = false
        await run(CANCEL_AFTER_MS)
        expect(sent()).toBeGreaterThan(0)
        await thenHazel(press)
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(0)
      })

      /** The connection open at the press takes the stop too, once a stop by Oak's key has been lost. The address takes none. */
      const overOpenConnection = async (more: object) => {
        back()
        guessing()
        socket.connection = { readyState: 1 }
        Object.assign(w, { losing: MANY, deaf: true, ...more })
        w.at[SHARED] = 'oak'
        vi.mocked(SocketActions.printerEmergencyStop).mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ result: 'ok' } as never), 400)))
      }

      it('only the open connection took it, and never said who it is: it may be another printer\'s, so the next one goes to Oak again, at once', async () => {
        await overOpenConnection({ socketOf: 'hazel', mute: true })
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
        await thenHazel(press)
        expect(sent()).toBe(1)
      })

      it.each([['before the press', true], ['only during it', false]])('only the open connection took it, and it named Oak %s: the next one leaves Oak alone', async (_, before) => {
        await overOpenConnection({ socketOf: 'oak', names: { oak: 'Workshop' } })
        if (before) await askWhoTheSocketIs(SHARED)
        press()
        await run(CANCEL_AFTER_MS + 1000)
        expect(stopState.phase).toBe('stopped')
        await thenHazel(press)
        await run(CANCEL_AFTER_MS + 1000)
        expect(sent()).toBe(0)
      })

      it('it took none until Hazel had named herself there: the next one goes to Oak again, at once', async () => {
        back()
        guessing()
        Object.assign(w, { losing: MANY, deaf: true })
        w.at[SHARED] = 'oak'
        press()
        await run(500)
        expect(sent()).toBeGreaterThan(0)
        w.at[SHARED] = 'hazel'
        await run(1500)
        w.deaf = false
        await run(CANCEL_AFTER_MS)
        expect(w.stops).toContain('hazel')
        await thenHazel(press)
        expect(sent()).toBe(1)
      })
    })

    it('Oak comes back while the entry\'s own key is still tried: that press goes on', async () => {
      back()
      w.losing = 1000
      press()
      await run(500)
      const before = w.losing
      noteRestarted('oak')
      await run(3000)
      expect(w.losing).toBeLessThan(before)
    })

    it('two keys: Oak stops over its own open connection while Pine is silent. A new press with Hazel there leaves Oak alone', async () => {
      back()
      account('oak', 'pine')
      // The entry's own key is Pine's, and Pine never answers.
      w.config.instances = [{ ...entry, stopId: 'pine' }]
      w.losing = Infinity
      press()
      await run(CANCEL_AFTER_MS + 1000)
      // Oak's comes from another entry, and the address names exactly Oak.
      Object.assign(w.config.instances[0], { stopId: 'oak', stopGuess: true })
      w.at[SHARED] = 'oak'
      w.names.oak = 'Workshop'
      socket.connection = { readyState: 1 }
      w.socketOf = 'oak'
      await askWhoTheSocketIs(SHARED)
      // Long enough for the stop by Oak's key to be sent, and lost.
      vi.mocked(SocketActions.printerEmergencyStop).mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ result: 'ok' } as never), 400)))
      const outcome = press()
      await run(500)
      await expect(outcome).resolves.toBe('stopped')
      expect(stopState).toMatchObject({ phase: 'stopped', silentOther: true })
      await run(CANCEL_AFTER_MS + 1000)
      // Oak prints again, and Hazel has the address.
      socket.connection = null
      w.socketOf = null
      w.at[SHARED] = 'hazel'
      Object.assign(w, { stops: [], losing: 0 })
      press()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).toContain('hazel')
      expect(w.stops).toContain('pine')
      expect(w.stops).not.toContain('oak')
    })

    describe('the address names exactly the printer that was saved for this entry, and takes the stop', () => {
      const own = (more: Record<string, unknown>) => {
        back()
        w.at[SHARED] = 'oak'
        w.config.instances = [{ ...entry, ...more }]
      }

      it.each([
        ['by the person\'s yes', { stopId: undefined, endpointId: 'oak' }],
        ['by the entry\'s own network name', { stopOwn: true }]
      ])('saved %s: stopped', async (_, more) => {
        own(more)
        const outcome = press()
        await run(1000)
        await expect(outcome).resolves.toBe('stopped')
        expect(new Set(w.stops)).toEqual(new Set(['oak']))
        expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Workshop' })
      })

      it('saved by its network name, on its card: stopped', async () => {
        own({ stopOwn: true })
        const outcome = sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak', alsoOwn: true })
        await run(1000)
        await expect(outcome).resolves.toBe('stopped')
      })

      it.each<Deed>([
        ['the address says nothing', () => { w.silent = true }],
        ['nobody is at the address, and only the key took it', () => { w.at = {} }],
        ['the address names Hazel', () => { w.at[SHARED] = 'hazel' }]
      ])('saved by its network name, but %s: not confirmed', async (_, but) => {
        own({ stopOwn: true })
        but()
        const outcome = press()
        await run(CANCEL_AFTER_MS + 1000)
        await expect(outcome).resolves.toBe('failed')
        expect(w.stops).toContain('oak')
        expect(stopState.phase).toBe('failed')
      })
    })

    it('the open connection has said it is Hazel: Oak gets nothing', async () => {
      // Its own address: what a connection said there is remembered.
      const ALDER = 'http://alder.local'
      onLocal(null, ALDER, 'hazel')
      account('oak')
      w.config.instances = [{ ...entry, apiUrl: ALDER }]
      await askWhoTheSocketIs(ALDER)
      w.frozen.add('socket')
      press()
      await run(CANCEL_AFTER_MS + 1000)
      expect(new Set(w.stops)).toEqual(new Set(['hazel']))
      // The connection itself never answered the stop, and without a key of its own an address proves nothing.
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
    })

    it.each(places)('%s, where nobody is at the address: Oak gets it by its key, and Workshop is not called stopped', async (_, pressed) => {
      back()
      w.at = {}
      pressed()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).toEqual(['oak'])
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unsettled' })
      expect(w.dispatch).not.toHaveBeenCalled()
    })

    it.each(places)('%s, where the printer there will not say who it is: it gets the stop all the same, at once', async (_, pressed) => {
      back()
      w.locked = 401
      pressed()
      await run(10)
      expect(w.stops).toContain('hazel')
      await run(CANCEL_AFTER_MS + 1000)
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', alsoSent: null })
    })

    it('the header over the open connection, before the printer has said who it is: Hazel stops, and Oak at most as well', async () => {
      back('hazel')
      w.names.hazel = 'Workshop'
      press()
      await run(CANCEL_AFTER_MS + 1000)
      expect(w.stops).toContain('hazel')
      expect(w.stops.filter(s => s === 'oak').length).toBeLessThan(2)
      expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Workshop', silentOther: false })
    })

    it.each(places)('%s, where Oak itself is at the address and says so: a kept key proves nothing, so it is not confirmed, and the key stays', async (_, pressed) => {
      back()
      w.at[SHARED] = 'oak'
      const outcome = pressed()
      await run(FAIL_AFTER_MS)
      expect(new Set(w.stops)).toEqual(new Set(['oak']))
      expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
      await expect(outcome).resolves.toBe('failed')
      expect(w.dispatch).not.toHaveBeenCalled()
    })

    it('Oak is stopped by its own press beside it: that does not settle Workshop', async () => {
      back()
      w.at = {}
      const workshop = sendStop({ id: null, apiUrl: SHARED, name: 'Workshop', store: null, alsoBy: 'oak' })
      const oak = sendStop({ id: 'oak', apiUrl: '', name: 'Oak', store: null })
      await run(FAIL_AFTER_MS)
      await expect(oak).resolves.toBe('stopped')
      await expect(workshop).resolves.toBe('failed')
    })
  })

  it.each(['Room 1234', 'Office 2026', 'Maple · 1A2B'])('called "%s": the printer at its address gets the stop, from the header and from its card', async name => {
    onLocal(null, HAZEL, 'hazel')
    w.config.instances = [{ name, apiUrl: HAZEL, active: true }]
    Object.assign(w, { name, names: { hazel: name } })
    press()
    await run(100)
    expect(new Set(w.stops)).toEqual(new Set(['hazel']))
    expect(stopState.phase).toBe('stopped')
    await run(CANCEL_AFTER_MS)
    w.stops.length = 0
    sendStop({ id: null, apiUrl: HAZEL, name, store: null })
    await run(10)
    expect(w.stops).toEqual(['hazel'])
    await run(CANCEL_AFTER_MS + 1000)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: 'hazel.local' })
  })

  it('the person said it is not Oak, which was at the address when this page opened: whoever is there now gets the stop', async () => {
    const ROWAN = 'http://rowan.local'
    onLocal('oak', ROWAN)
    await askWhoTheSocketIs(ROWAN)
    socket.connection = null
    w.at[ROWAN] = 'elm'
    sendStop(card(ROWAN, ['oak']))
    await run(CANCEL_AFTER_MS + 1000)
    expect(new Set(w.stops)).toEqual(new Set(['elm']))
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })
})

describe('what the address said of itself before the press, on the no-access screen (KAN-14344)', () => {
  it('its printer gets the stop at once by its own key too, and is said to have stopped. The entry\'s own is not confirmed', async () => {
    account('oak')
    onLocal(null, HAZEL, 'oak')
    w.config.instances = [{ name: 'Garage', apiUrl: HAZEL, active: true }]
    Object.assign(w, { name: 'Garage', socketOf: null })
    socket.connection = null
    localSession.refused = { apiUrl: HAZEL, printerId: null, reportedId: 'oak' }
    const outcome = press()
    await run(1)
    // Over the address and by its key, in the press itself.
    expect(w.stops).toEqual(['oak', 'oak'])
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 50; i++) { await run(50); phases.add(stopState.phase) }
    expect(phases).not.toContain('stopped')
    await expect(outcome).resolves.toBe('failed')
    expect(agreedWords({ ...stopState })?.title).toBe('Oak stopped. Garage: not confirmed.')
  })

  it('an id the page itself was opened by still confirms', async () => {
    account('oak')
    onLocal(null, HAZEL, 'oak')
    Object.assign(w, { name: 'Oak', socketOf: null })
    socket.connection = null
    localSession.refused = { apiUrl: HAZEL, printerId: 'oak' }
    const outcome = press()
    await run(1000)
    await expect(outcome).resolves.toBe('stopped')
  })
})

describe('another printer answers at its address for a while, during one press', () => {
  const pressed = () => sendStop({ id: 'hazel', apiUrl: HAZEL, name: 'Hazel', store: null })

  it('another printer saved here has its address for a while: it gets nothing, the address is asked on, and Hazel gets the stop once she is back', async () => {
    account('oak')
    w.at[HAZEL] = 'hazel'
    // The first stops are lost; Oak has the address from 250 ms to 3 s.
    w.deaf = true
    setTimeout(() => { w.at[HAZEL] = 'oak' }, 250)
    setTimeout(() => { w.deaf = false }, 1000)
    setTimeout(() => { w.at[HAZEL] = 'hazel' }, 3000)
    pressed()
    await run(3000)
    expect(w.stops).toEqual([])
    await run(CANCEL_AFTER_MS - 3000)
    expect(w.stops).toContain('hazel')
    expect(w.stops).not.toContain('oak')
  })

  it('another printer saved here answers at its address: the notice says so at once, while the address is asked on', async () => {
    account('oak')
    w.at[HAZEL] = 'oak'
    w.deaf = true
    setTimeout(() => { w.at[HAZEL] = 'hazel' }, 3000)
    pressed()
    await run(500)
    expect(stopState).toMatchObject({ phase: 'failed', trying: true, savedThere: true })
    expect(agreedWords({ ...stopState })).toEqual({
      title: 'Hazel: not confirmed.',
      detail: 'A different printer is at Hazel\'s address. Use the stop on the printer\'s screen if it shows one, or switch it off at the power.'
    })
    await run(2000)
    expect(stopState).toMatchObject({ phase: 'failed', trying: true, savedThere: true })
    await run(1500)
    expect(stopState.savedThere).toBe(false)
  })

  it('a connection made again to its address during the press counts as the address: once it says it is Hazel, the stop goes over it', async () => {
    account('oak')
    onLocal('hazel', HAZEL, 'oak')
    socket.connection = null
    w.socketOf = null
    // The address answers as Oak, and every stop sent there by request is lost.
    w.deaf = true
    press()
    await run(1000)
    expect(w.stops).toEqual([])
    // Then the address says nothing, and the page's connection opens again and says it is Hazel.
    w.silent = true
    w.socketOf = 'hazel'
    socket.connection = { readyState: 1 }
    askWhoTheSocketIs(HAZEL)
    await run(500)
    expect(w.stops).toEqual(['hazel'])
  })

  it('a printer nobody here knows refuses the stop at its address: it gets no second one there, the address is asked on, and Hazel gets hers once she is back', async () => {
    w.at[HAZEL] = 'elm'
    w.refusing.add('http')
    setTimeout(() => { w.at[HAZEL] = 'hazel'; w.refusing.delete('http') }, 2000)
    pressed()
    await run(CANCEL_AFTER_MS)
    expect(w.stops.filter(p => p === 'elm')).toHaveLength(1)
    expect(w.stops).toContain('hazel')
  })

  it('a printer nobody here knows refuses the stop by request: a page connection made again that says nothing still gets the stop', async () => {
    onLocal('hazel', HAZEL, 'elm')
    // The page's own client is not on the address, so the plain request goes there, and is turned away.
    w.baseURL = ''
    socket.connection = null
    w.socketOf = null
    w.refusing.add('http')
    press()
    await run(1000)
    expect(w.stops).toEqual(['elm'])
    w.socketOf = 'hazel'
    w.mute = true
    socket.connection = { readyState: 1 }
    await run(1600)
    expect(w.stops).toContain('hazel')
  })

  it('a printer nobody here knows takes the stop at its address: it gets no second one there, and Hazel gets hers once she is back', async () => {
    w.at[HAZEL] = 'elm'
    setTimeout(() => { w.at[HAZEL] = 'hazel' }, 2000)
    pressed()
    await run(CANCEL_AFTER_MS)
    expect(w.stops.filter(p => p === 'elm')).toHaveLength(1)
    expect(w.stops).toContain('hazel')
  })

  it('a printer nobody here knows whose stops are lost on the way: they are sent again until one is answered', async () => {
    w.at[HAZEL] = 'elm'
    w.deaf = true
    setTimeout(() => { w.deaf = false }, 1500)
    pressed()
    await run(1400)
    expect(w.stops).toEqual([])
    await run(CANCEL_AFTER_MS - 1400)
    expect(w.stops.filter(p => p === 'elm')).toHaveLength(1)
  })

  it('a printer that turns away both the stop and the question who it is: nothing more goes there until somebody names itself, then the stop goes', async () => {
    w.at[HAZEL] = 'hazel'
    lockedAway()
    setTimeout(() => { w.locked = null; w.refusing.delete('http') }, 2000)
    pressed()
    await run(1900)
    expect(w.stops).toEqual(['hazel'])
    await run(CANCEL_AFTER_MS - 1900)
    expect(w.stops.filter(p => p === 'hazel').length).toBeGreaterThan(1)
  })

  it('an id saved nowhere took the request\'s stop, then another printer saved here answered there: a page connection made again that says that id still gets the stop', async () => {
    account('oak')
    onLocal('hazel', HAZEL, 'elm')
    w.baseURL = ''
    socket.connection = null
    w.socketOf = null
    press()
    await run(300)
    expect(w.stops).toEqual(['elm'])
    w.at[HAZEL] = 'oak'
    await run(1500)
    w.silent = true
    w.socketOf = 'elm'
    socket.connection = { readyState: 1 }
    askWhoTheSocketIs(HAZEL)
    await run(500)
    expect(w.stops.filter(p => p === 'elm')).toHaveLength(2)
  })

  it('this printer that the account shows online, sent to again after another took it, where an id saved nowhere was last named and the address is locked: it still gets the stop', async () => {
    cloudState.printers = [{ id: 'hazel', name: 'hazel', online: true }] as never
    w.refuses = 'muon3d'
    w.config.instances.push(saved('hazel', HAZEL))
    noteAnotherThere(HAZEL, 'new-one')
    w.at[HAZEL] = 'hazel'
    w.locked = 401
    sendStop({ id: 'hazel', apiUrl: HAZEL, name: 'Hazel', store: null, moved: true })
    await run(3000)
    expect(w.stops).toContain('hazel')
  })

  // The page's printer at the same address is saved without an id under another name than the one there gives, so its press is
  // not confirmed, and this press's way to the address stays open.
  // `tries`: Hazel's own, in the 3 s after. 0 stands for "at most 1": with Oak named there, only the try under way may go.
  // 2 where nobody is named: her retries at 2.1 and 3.3 s go on. 1 otherwise: the try at 2.1 s reaches her.
  it.each([
    ['names Hazel: the stop goes there', () => { w.at[HAZEL] = 'hazel' }, true, 1],
    ['names Oak: Hazel gets nothing, and at most the try under way goes', () => { w.at[HAZEL] = 'oak' }, false, 0],
    ['names nobody: Hazel gets nothing, and it is still tried', () => { delete w.at[HAZEL] }, false, 2],
    ['is silent: the stop goes there', () => { w.at[HAZEL] = 'hazel'; w.silent = true }, true, 1]
  ])('another page\'s connection is pressed at the same address, and then the address %s', async (_, then, hazel, tries) => {
    account('oak')
    w.deaf = true
    const outcome = pressed()
    await run(500)
    w.config.instances.push(saved(null, HAZEL, true))
    w.config.apiUrl = HAZEL
    w.socketOf = 'oak'
    socket.connection = { readyState: 1 }
    await askWhoTheSocketIs(HAZEL)
    // The page is on that address, so its own press posts through the page's client (`w.posts`): `httpSends` is Hazel's alone.
    w.baseURL = HAZEL
    printerTransportBinding.remote = false
    press()
    await run(500)
    const before = w.httpSends
    const posted = w.posts.length
    w.deaf = false
    then()
    await run(3000)
    expect(w.stops.includes('hazel')).toBe(hazel)
    if (tries === 0) expect(w.httpSends - before).toBeLessThanOrEqual(1)
    else expect(w.httpSends - before).toBeGreaterThanOrEqual(tries)
    // The page's own press, for a card without an id, goes on there as in the live release. That is meant.
    expect(w.posts.length).toBeGreaterThan(posted)
    if (!hazel) await expect(outcome).resolves.toBe('failed')
    // Hazel is named there only by her own id: none of these gives it but the first.
    if (w.at[HAZEL] !== 'hazel' || w.silent) expect(knownThere(HAZEL)).not.toBe('hazel')
  })

  it('another page is confirmed there under the name it is saved under: this press sends nothing more there, also once Hazel answers', async () => {
    account('oak')
    w.deaf = true
    pressed()
    await run(500)
    // Saved without an id under the very name the printer there gives: the answer of its open connection confirms it.
    w.config.instances.push({ ...saved(null, HAZEL, true), name: 'oak' })
    w.config.apiUrl = HAZEL
    w.socketOf = 'oak'
    socket.connection = { readyState: 1 }
    await askWhoTheSocketIs(HAZEL)
    press()
    await run(500)
    expect(stopState.phase).toBe('stopped')
    const before = w.httpSends
    w.deaf = false
    w.at[HAZEL] = 'hazel'
    await run(3000)
    expect(w.stops).not.toContain('hazel')
    expect(w.httpSends - before).toBe(0)
  })

  it('this printer named at its address once the press is over: noted nowhere', async () => {
    forgetAddresses()
    w.held.add('hazel')
    w.dial = { held: 100 }
    w.at[HAZEL] = 'hazel'
    w.slow = 300
    pressed()
    await run(1000)
    expect(stopState.phase).toBe('stopped')
    expect(knownThere(HAZEL)).toBeNull()
  })

  it('who is at its address, answered once the press is over: noted nowhere', async () => {
    forgetAddresses()
    w.held.add('hazel')
    w.dial = { held: 100 }
    w.at[HAZEL] = 'oak'
    w.slow = 300
    pressed()
    await run(1000)
    expect(stopState.phase).toBe('stopped')
    expect(namedLast(HAZEL)).not.toBe('oak')
  })
})

it.each([
  ['silent', () => { w.silent = true }],
  ['locked', () => { w.locked = 401 }]
])('a card without an id, where another printer saved here named itself before the press, and the address is %s: the stop goes there at once', async (_, during) => {
  w.config.instances.push(saved(null, HAZEL), saved('oak', OAK))
  noteAnotherThere(HAZEL, 'oak')
  w.at[HAZEL] = 'x'
  during()
  sendStop({ id: null, apiUrl: HAZEL, name: 'x', store: null })
  await run(100)
  expect(w.stops).toContain('x')
})

describe('a stop that has no answer for a while holds back none after it', () => {
  const pressed = () => sendStop({ id: 'hazel', apiUrl: HAZEL, name: 'Hazel', store: null })

  it('a send with no answer for 2 s: the next try goes beside it at its usual time', async () => {
    w.at[HAZEL] = 'hazel'
    w.frozen = new Set(['http'])
    pressed()
    await run(2000)
    expect(w.httpSends).toBe(1)
    await run(400)
    expect(w.httpSends).toBe(2)
  })

  it('the first send answers late, after the next went: that answer counts, and the press is "Stopped" once', async () => {
    w.at[HAZEL] = 'hazel'
    w.httpLate = [3000]
    setTimeout(() => { w.deaf = true }, 100)
    // The notice, not the press's returned value: that is settled as "failed" at 2 s, before this answer.
    pressed()
    await run(2500)
    expect(w.httpSends).toBeGreaterThan(1)
    expect(stopState.phase).not.toBe('stopped')
    await run(1000)
    expect(stopState.phase).toBe('stopped')
    await run(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
    expect(w.stops).toEqual(['hazel'])
  })

  it('the press ends while sends still wait for their answer: what they answer afterwards changes nothing', async () => {
    w.at[HAZEL] = 'hazel'
    w.httpLate = [8000, 8000, 8000, 8000, 8000, 8000]
    forgetAddresses()
    pressed()
    await run(CANCEL_AFTER_MS + 100)
    expect(w.httpSends).toBeGreaterThan(1)
    // What was heard while the press lasted may be kept. From its end on, nothing more is.
    forgetAddresses()
    const then = JSON.stringify(stopState)
    await run(10_000)
    expect(JSON.stringify(stopState)).toBe(then)
    expect(knownThere(HAZEL)).toBeNull()
  })
})

describe('an address that is listed only as the stop goes, and leaves it unanswered', () => {
  const NEW = 'http://new.local'
  /** The press, with the list read a moment later: the address is not known when the ways are put together. */
  const pressed = async () => {
    forgetAddresses()
    w.config.instances = [saved('oak', OAK)]
    w.at[NEW] = 'hazel'
    w.frozen = new Set(['http'])
    let read = () => {}
    w.listing = new Promise<void>(resolve => { read = resolve })
    sendStop({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null })
    await run(10)
    Object.assign(w.lists, { cloud: [{ printerId: 'hazel', localAddrs: ['new.local'] }], cloudAt: Date.now() })
    read()
  }

  it('gets a try at 0, 2300 and 4900, while the ones before still wait', async () => {
    await pressed()
    await run(990)
    expect(w.stops).toEqual(['hazel'])
    await run(1400)
    expect(w.stops).toEqual(['hazel', 'hazel'])
    await run(2600)
    expect(w.stops).toEqual(['hazel', 'hazel', 'hazel'])
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual(['hazel', 'hazel', 'hazel'])
  })

  it('gets no more once a printer saved here as another names itself there', async () => {
    await pressed()
    await run(990)
    w.at[NEW] = 'oak'
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual(['hazel'])
    expect(stopState.phase).not.toBe('stopped')
  })
})
