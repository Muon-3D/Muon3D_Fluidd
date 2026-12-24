import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { CANCEL_AFTER_MS, FAIL_AFTER_MS, askWhoTheSocketIs, dismissStop, emergencyStop, markStopped, openPrinter, sendStop, stopMarks, stopState, tryStopAgain, useStopRoutes } from '../emergency-stop'
import { forgetAddresses, noteAnotherThere, noteKept, noteSeen } from '../connection-proof'
import { stopRoutes } from '../stop-ways'
import { pressCardStop } from '../card-stop'
import { noteOpenStarted } from '@/services/printer-pages/generation'
import { SocketActions } from '@/api/socketActions'
import { agreedWords } from '@/components/layout/stop-words'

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
  /** The ways the printer itself refuses: 'muon3d'. */
  refusing: new Set<string>(),
  /** Muon3D's nearby list, while it is still being read. */
  listing: null as Promise<void> | null,
  route: { params: {} as { printer?: string } },
  active: null as string | null,
  slugs: {} as Record<string, unknown>,
  config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } },
  baseURL: '',
  name: ''
}))

const never = () => new Promise<never>(() => { /* no answer */ })
const ok = () => new Response(JSON.stringify({ result: 'ok' }))
function reach (way: string, printer: string | undefined, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  if (signal) w.signals.push(signal)
  if (!printer) return Promise.reject(new TypeError('Failed to fetch'))
  w.stops.push(printer)
  return w.frozen.has(way) ? never() : Promise.resolve(true)
}
const originOf = (url: string) => new URL(url).origin

vi.mock('@/store', () => ({
  default: {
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
  resolveSlug: (slug: string) => w.slugs[slug] ?? null
}))
vi.mock('@/api/socketActions', () => ({
  SocketActions: { serverMuonIdentity: vi.fn(async () => w.socketOf && !w.mute ? { endpoint_id: w.socketOf, name: w.socketOf } : undefined), printerEmergencyStop: vi.fn(async () => { const taken = w.socketOf ? await reach('socket', w.socketOf) : undefined; return taken ? { result: 'ok' } : undefined }) }
}))
vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: {
    get defaults () { return { baseURL: w.baseURL, headers: { common: {} } } },
    get: async () => w.locked === null ? { status: 404 } : { status: w.locked },
    post: async (_url: string, _data: unknown, o: { signal: AbortSignal }) => { await reach('http', w.at[w.baseURL], o.signal); return { status: 200, data: { result: 'ok' } } }
  }
}))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], status: {}, config: { relay_url: 'https://relay.test' } },
  heldConnection: (id: string) => {
    if (!w.held.has(id)) return null
    const open = { fetch: async (_p: string, i: RequestInit) => { await reach('held', id, i.signal!); return ok() } }
    return w.dial.held ? new Promise(resolve => setTimeout(() => resolve(open), w.dial.held)) : Promise.resolve(open)
  },
  accessForStop: async () => ({ relay_url: 'https://relay.test' })
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: { cloud: [], found: [] },
  refreshCloudNearby: async () => { await w.listing },
  lanFetch: async (url: string, i: RequestInit) => { await reach('http', w.at[originOf(url)], i.signal!); return ok() },
  localNetworkPermission: async () => 'granted'
}))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({
  cloudRouteOpen: (id: string) => {
    if (w.brokenBuilder) throw new Error('broken')
    return (cloudState.printers as Array<{ id: string }>).some(p => p.id === id)
  }
}))
vi.mock('@/services/muon-cloud/identity-check', () => ({
  compareIdentity: (identity: { endpoint_id?: string } | undefined, [id]: string[]) => ({ verdict: !identity?.endpoint_id ? 'unknown' : identity.endpoint_id === id ? 'match' : 'mismatch' }),
  verifyLocalIdentity: async (url: string, [id]: string[]) => {
    await new Promise(resolve => setTimeout(resolve, 20))
    if (w.locked !== null) return { verdict: 'refused' }
    const found = w.at[originOf(url)]
    return !found ? { verdict: 'unknown' } : found === id ? { verdict: 'match' } : { verdict: 'mismatch', foundId: found, foundName: found }
  }
}))
vi.mock('@/services/muon-cloud/iroh', () => ({
  postOnce: async (_relay: string, id: string, _route: string, _path: string, signal: AbortSignal, sending?: () => void, needless?: () => boolean) => {
    if (w.dial.muon3d) await new Promise(resolve => setTimeout(resolve, w.dial.muon3d))
    if (needless?.()) throw new Error('already confirmed')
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
  printerTransportBinding.remote = false
  useStopRoutes(stopRoutes)
})

afterEach(async () => {
  await run(CANCEL_AFTER_MS + 1000)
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
  ])('with no id, a damaged saved entry with %s costs no stop over the socket', async (_, damage) => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances.push({ ...saved('oak', OAK), ...damage })
    askWhoTheSocketIs(HAZEL)
    await run(0)
    const outcome = press()
    // At once: in the press itself.
    expect(overSocket()).toHaveBeenCalledOnce()
    await run(100)
    expect(socket.close).not.toHaveBeenCalled()
    await expect(outcome).resolves.toBe('stopped')
  })

  it('with no id, a damaged entry at the address itself costs no stop over the socket', async () => {
    onLocal(null, HAZEL, 'oak')
    w.config.instances = [{ ...saved(null, HAZEL, true), name: 42, mdnsHost: 7 }, saved('oak', OAK)]
    askWhoTheSocketIs(HAZEL)
    await run(0)
    const outcome = press()
    expect(overSocket()).toHaveBeenCalledOnce()
    await run(100)
    await expect(outcome).resolves.toBe('stopped')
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

  it('is judged afresh by a new press', async () => {
    await pressedOnOak()
    socket.connection!.readyState = 1
    w.socketOf = 'hazel'
    askWhoTheSocketIs(HAZEL)
    await run(0)
    press()
    expect(overSocket()).toHaveBeenCalledOnce()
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
    w.mute = true
    press()
    await run(100)
    expect(stopState.phase).toBe('stopped')
  })

  it('no id, made again during the press and silent: never "Stopped"', async () => {
    await cutAndReopened(null)
    const phases = new Set<string>()
    for (let i = 0; i < CANCEL_AFTER_MS / 100; i++) { await run(100); phases.add(stopState.phase) }
    expect(phases).not.toContain('stopped')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('and stopped once it says who it is within the press', async () => {
    const at = await cutAndReopened(null)
    expect(stopState.phase).not.toBe('stopped')
    w.mute = false
    askWhoTheSocketIs(at)
    await run(0)
    expect(stopState.phase).toBe('stopped')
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

  it('no id, the same name: stopped, as usual', async () => {
    expect(await namedMidway(null, 'x')).toContain('stopped')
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
  it.each(alive)('a printer that is %s was not installed afresh: a stranger at its old address gets nothing', async (_, shows) => {
    w.frozen = new Set(['held', 'muon3d'])
    shows()
    pressed('smew')
    await run(CANCEL_AFTER_MS)
    noteAnotherThere(HAZEL, 'smew')
    w.locked = 401
    tryStopAgain()
    await run(CANCEL_AFTER_MS)
    expect(w.stops).not.toContain('smew')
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
      detail: 'oak was the last to answer at hazel\'s address, and has its own stop under All printers. Stop hazel on its own screen, or unplug it.'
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

  it('opens that printer\'s own ways at once, beside the address, which gets no second stop', async () => {
    pressed()
    await run(1000)
    expect(w.stops).toEqual(['the door'])
    late = 'hazel'
    await run(150)
    expect(w.stops).toEqual(['the door', 'hazel'])
    expect(stopState).toMatchObject({ phase: 'stopped', printerName: 'Hazel' })
  })

  it('opens them once, and not after the press has ended', async () => {
    w.frozen.add('muon3d')
    late = 'hazel'
    pressed()
    await run(CANCEL_AFTER_MS)
    expect(w.stops).toEqual(['the door', 'hazel'])
    late = null
    pressed()
    await run(CANCEL_AFTER_MS + 50)
    late = 'hazel'
    await run(1000)
    expect(w.stops).toEqual(['the door', 'hazel', 'the door'])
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

  it('with the socket to it still coming back: not confirmed yet, until the press ends', async () => {
    onLocal('hazel', HAZEL)
    socket.connection = { readyState: 3 }
    w.socketOf = null
    sendStop({ id: 'hazel', apiUrl: OAK, name: 'hazel', store: store as never, moved: true })
    w.at[OAK] = 'hazel'
    await run(FAIL_AFTER_MS + 100)
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
    await run(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ why: 'unreached', trying: false })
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
