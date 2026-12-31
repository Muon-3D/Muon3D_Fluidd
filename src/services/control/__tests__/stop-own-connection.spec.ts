/**
 * @vitest-environment-options { "url": "http://hazel.local/" }
 *
 * KAN-14154: a press also opens a connection of the stop's own to the printer, on a page the printer serves.
 * No request is answered here (`requests.answered`), so what arrives, arrives over that connection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { CANCEL_AFTER_MS, FAIL_AFTER_MS, dismissStop, markStopped, sendStop, stopMarks, stopState, tryStopAgain, useStopRoutes, type StopTarget } from '../emergency-stop'
import { noteAnotherThere } from '../connection-proof'
import { BESIDE_AT_ONCE, HANGS_AFTER_MS, SAYS_WITHIN_MS, openLine } from '../stop-socket'
import { stopRoutes } from '../stop-ways'
import { agreedWords } from '@/components/layout/stop-words'
import { FakeSocket, names, useFakeSockets } from './own-connection'

/** `after`: how long a request takes. `only`: the one address where any is answered. `answered: 'who'`: only who is there is answered, no stop. */
const requests = vi.hoisted(() => ({
  answered: false as boolean | 'who',
  stops: [] as string[],
  who: 'hazel',
  /** What it calls itself, where that is not its id. */
  called: null as string | null,
  after: 0,
  only: '',
  /**
   * One address by one: who is there at each question, one after the other, and how long its stop takes, null for never,
   * 'refused' where it turns the stop away.
   */
  at: {} as Record<string, { who: string[], stops: number | null | 'refused' }>
}))
const page = vi.hoisted(() => ({ config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } }, known: [] as string[], listed: [] as string[] }))

/** As a request that waits until it is given up. */
const waits = (signal?: AbortSignal | null) => new Promise<never>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))

vi.mock('@/store', () => ({
  default: { state: { config: page.config, socket: {} }, getters: { get 'config/getInstances' () { return page.config.instances } }, commit: () => {}, dispatch: async () => {} }
}))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/printer-pages', () => ({ plainHostsOnPage: (): string[] => [] }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverMuonIdentity: () => new Promise(() => {}), printerEmergencyStop: async (): Promise<undefined> => undefined } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { defaults: { baseURL: '', headers: { common: {} } }, get: () => new Promise(() => {}), post: () => new Promise(() => {}) } }))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], config: null, account: null },
  heldConnection: (): null => null,
  accessForStop: () => new Promise(() => {})
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: { cloud: [], found: [] },
  refreshCloudNearby: () => {
    if (!page.listed.length) return new Promise(() => {})
    discoveryState.cloud = [{ printerId: 'hazel', name: 'Hazel', localAddrs: page.listed }] as never
    return Promise.resolve()
  },
  lanAddresses: (): string[] => [],
  lanFetch: async (url: string, init?: RequestInit) => {
    const one = requests.at[new URL(url).host]
    if (one) {
      if (init?.method !== 'POST') {
        const who = one.who.length > 1 ? one.who.shift() : one.who[0]
        return new Response(JSON.stringify({ result: { endpoint_id: who } }))
      }
      if (one.stops === null) return waits(init?.signal)
      if (one.stops === 'refused') return new Response('{}', { status: 403 })
      const answersAfter = one.stops
      await new Promise(resolve => setTimeout(resolve, answersAfter))
      return new Response('{"result":"ok"}')
    }
    if (!requests.answered || !url.startsWith(requests.only)) return waits(init?.signal)
    if (requests.after) await new Promise(resolve => setTimeout(resolve, requests.after))
    if (init?.method !== 'POST') return new Response(JSON.stringify({ result: { endpoint_id: requests.who, name: requests.called ?? requests.who } }))
    if (requests.answered === 'who') return waits(init?.signal)
    requests.stops.push(url)
    return new Response('{"result":"ok"}')
  },
  localNetworkPermission: async () => 'granted'
}))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({ cloudRouteOpen: () => false }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: () => page.known }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: () => false, wantsBluetoothFor: () => false }))

const HERE = 'http://hazel.local'
const SOCKET = 'ws://hazel.local/websocket'
const CHROMIUM = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: 'hazel', apiUrl: HERE, name: 'Hazel', store: null, ...over })
const at = (url: string, says: ReturnType<typeof names> | undefined) => { FakeSocket.at = asked => asked === url ? says : undefined }
/** The stops that went over a connection of the stop's own, by the address. */
const sent = () => FakeSocket.stops
const past = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const press = (over?: Partial<StopTarget>) => {
  const outcome = { is: '' }
  sendStop(target(over)).then(o => { outcome.is = o })
  return outcome
}
const makeWay = vi.fn()
const before = Vue.$socket

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { userAgent: CHROMIUM })
  useFakeSockets()
  Object.assign(requests, { answered: false, stops: [], who: 'hazel', called: null, after: 0, only: '', at: {} })
  page.listed = []
  discoveryState.cloud = []
  Object.assign(page.config, { apiUrl: '', instances: [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }] })
  page.known = []
  cloudState.printers = [{ id: 'oak', name: 'Oak' }] as never
  makeWay.mockReset()
  Vue.$socket = { connection: null, retryNow: vi.fn(), makeWay } as never
  useStopRoutes(stopRoutes)
})
afterEach(async () => {
  await past(CANCEL_AFTER_MS)
  expect(FakeSocket.all.filter(s => s.readyState < 2), 'left open after the press').toEqual([])
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the stop opens a connection of its own', () => {
  it('KAN-14154: a press reaches the printer and is confirmed while no request is answered', async () => {
    at(SOCKET, names('hazel'))
    const outcome = press()
    await past(20)
    expect(outcome.is).toBe('stopped')
    expect(stopState.phase).toBe('stopped')
    // Asked who it is, then the stop: no subscription, nothing else.
    expect(FakeSocket.all).toHaveLength(1)
    expect(FakeSocket.all[0].sent.map(c => c.method)).toEqual(['server.muon.identity', 'printer.emergency_stop'])
    expect(FakeSocket.all[0].readyState).toBe(3)
  })

  it('goes out in the same tick as the press', () => {
    press()
    expect(FakeSocket.all.map(s => s.url)).toEqual([SOCKET])
  })

  it('another printer that is known here gets nothing over it, and it is said', async () => {
    at(SOCKET, names('oak', 'Oak'))
    const outcome = press()
    await past(FAIL_AFTER_MS)
    expect(sent()).toEqual([])
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', socketOther: true, there: 'Oak' })
  })

  it('another printer that already took it by a request is said once', async () => {
    Object.assign(requests, { answered: true, who: 'oak' })
    at(SOCKET, names('oak', 'Oak'))
    press()
    await past(FAIL_AFTER_MS)
    expect(sent()).toEqual([])
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', socketOther: false })
  })

  it('an id nobody knows may be this printer installed afresh: it gets the stop, and is never called stopped', async () => {
    at(SOCKET, names('new-id', 'Muon M1'))
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'elsewhere', newIdentity: true })
  })

  it('one that does not say who it is gets the stop 1.5 s after the opening, and is never called stopped, also when it says so later', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    const outcome = press()
    await past(SAYS_WITHIN_MS - 50)
    expect(sent()).toEqual([])
    await past(100)
    expect(sent()).toEqual([SOCKET])
    FakeSocket.all[0].answer('server.muon.identity', { result: { endpoint_id: 'hazel' } })
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: 'hazel.local' })
  })

  it('its silence is made up for by no other answer: a request says who is there, and this stop is still not called stopped', async () => {
    requests.answered = 'who'
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
  })

  it('one that answers that it can\'t say gets it at once, and is never called stopped', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? { error: { code: -32601, message: 'Method not found' } } : { result: 'ok' })
    const outcome = press()
    await past(20)
    expect(sent()).toEqual([SOCKET])
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('failed')
  })

  it('silent, and the address has meanwhile named another printer by request: nothing goes over it', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    Object.assign(requests, { answered: true, who: 'oak' })
    press()
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([])
  })

  it.each([
    ['from its card', false],
    ['from the page header', true]
  ])('silent for 1.6 s, and a printer nobody here knows has refused the stop by request, %s: it still gets the stop', async (_, header) => {
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    requests.at['hazel.local'] = { who: ['elm'], stops: 'refused' }
    if (header) page.config.apiUrl = HERE
    press(header ? { store: store as never } : {})
    await past(SAYS_WITHIN_MS + 100)
    expect(sent()).toEqual([SOCKET])
  })

  it('silent for 1.6 s, and a printer nobody here knows has taken the stop by request: it still gets the stop', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    requests.at['hazel.local'] = { who: ['elm'], stops: 0 }
    press()
    await past(SAYS_WITHIN_MS + 100)
    expect(sent()).toEqual([SOCKET])
  })

  it('silent, and the last id named at the address before the press is one nobody here knows, with the address silent too: it gets the stop', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? undefined : { result: 'ok' })
    noteAnotherThere(HERE, 'new-one')
    press()
    await past(SAYS_WITHIN_MS + 100)
    expect(sent()).toEqual([SOCKET])
  })

  it('with no id for it the stop goes, and its answer alone is not called stopped', async () => {
    page.config.instances = [{ name: 'Hazel', apiUrl: HERE }]
    at(SOCKET, names('hazel'))
    const outcome = press({ id: null })
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
    expect(stopState.why).toBe('unproven')
  })

  it('one that gives a name and no id gets it, and is not called stopped: what it calls itself is said (KAN-14331)', async () => {
    const entry = { name: 'Hazel', apiUrl: HERE }
    page.config.instances = [entry]
    at(SOCKET, method => ({ result: method === 'server.muon.identity' ? { display: 'Birch' } : 'ok' }))
    const outcome = press({ id: null, entry })
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ why: 'unproven', answersAs: 'Birch' })
  })

  it('a printer the person said this one is not gets nothing over it', async () => {
    at(SOCKET, names('oak', 'Oak'))
    press({ id: null, notSame: ['oak'] })
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([])
  })

  it('where the person said so of one printer, any other one there gets it without waiting for a request', async () => {
    at(SOCKET, names('new-id'))
    press({ id: null, notSame: ['oak'] })
    await past(20)
    expect(sent()).toEqual([SOCKET])
  })

  it('a printer that will not take it from this page: no word of its own, the other ways decide', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? names('hazel')(method) : { error: { code: -32602, message: 'Unauthorized' } })
    const outcome = press()
    await past(FAIL_AFTER_MS)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: true })
  })
})

it('a name that cannot be read costs no stop on the way that heard it (KAN-14344)', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // Another one by a request first, then this one on the connection: two of them, so the notice looks for a name to say.
  Object.assign(requests, { answered: 'who', who: 'oak' })
  at(SOCKET, names('hazel'))
  press({ name: 42 as never })
  await past(CANCEL_AFTER_MS)
  expect(sent()).toEqual([SOCKET])
})

describe('two printers name themselves at one address in one press', () => {
  /** What the notice says of it, at once or once the second one has spoken. */
  const careful = { phase: 'failed', why: 'unproven', sentTo: 'hazel.local', socketOther: true, there: 'oak' }

  it('a request says another one first, then this one on the stop\'s own connection, which stops: never "Stopped"', async () => {
    Object.assign(requests, { answered: 'who', who: 'oak' })
    at(SOCKET, names('hazel'))
    const outcome = press()
    await past(20)
    expect(sent()).toEqual([SOCKET])
    expect(stopState).toMatchObject(careful)
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ ...careful, trying: false })
  })

  it('this one on that connection first, and the request says another one after it: "Stopped" is taken back at once, on the card too', async () => {
    Object.assign(requests, { answered: 'who', who: 'oak', after: 300 })
    at(SOCKET, names('hazel'))
    const outcome = press()
    await past(20)
    expect(outcome.is).toBe('stopped')
    markStopped('card', target())
    await past(300)
    expect(stopState).toMatchObject(careful)
    expect(Object.keys(stopMarks.stopped)).toEqual([])
    expect(Object.keys(stopMarks.failed)).toEqual(['card'])
    stopMarks.failed = {}
  })

  it('it is taken back also where the person has put "Stopped" away by then', async () => {
    Object.assign(requests, { answered: 'who', who: 'oak', after: 300 })
    at(SOCKET, names('hazel'))
    press()
    await past(20)
    dismissStop()
    await past(300)
    expect(stopState).toMatchObject(careful)
  })

  it('another one on that connection first, then a request says this one and stops: never "Stopped"', async () => {
    Object.assign(requests, { answered: true, who: 'hazel', after: 50 })
    at(SOCKET, names('oak', 'oak'))
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(requests.stops.length).toBeGreaterThan(0)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject(careful)
  })

  it.each([
    ['the request first', 0, 'oak', 'hazel'],
    ['its own connection first', 50, 'hazel', 'oak']
  ])('the same at another address it is known by, %s', async (_, after, byRequest, onLine) => {
    const THERE = 'http://192.168.1.44'
    page.config.instances = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Hazel', apiUrl: THERE, endpointId: 'hazel' }]
    Object.assign(requests, { answered: true, who: byRequest, after, only: THERE })
    at('ws://192.168.1.44/websocket', names(onLine))
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: '192.168.1.44' })
  })

  it.each([
    ['its own key from before the press', { alsoOwn: true as const }, 'stopped'],
    ['only a key once met there', {}, 'failed']
  ])('a card without an id, whose printer names itself: %s', async (_, own, phase) => {
    page.config.instances = [{ name: 'Hazel', apiUrl: HERE }]
    at(SOCKET, names('oak', 'Oak'))
    press({ id: null, alsoBy: 'oak', ...own })
    await past(CANCEL_AFTER_MS)
    expect(sent()).toContain(SOCKET)
    expect(stopState.phase).toBe(phase)
  })

  it('one printer that says the same everywhere is "Stopped", and stays so', async () => {
    Object.assign(requests, { answered: 'who', who: 'hazel', after: 300 })
    at(SOCKET, names('hazel'))
    press()
    await past(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'stopped', socketOther: false })
  })

  it.each([
    ['after', 0, 200],
    ['before', 300, 50]
  ])('its own key proves it %s another printer at the address has taken the stop: "Stopped" stays, and the other one is named beside it', async (_, after, byKey) => {
    Object.assign(requests, { answered: true, who: 'oak', after })
    useStopRoutes({ ...stopRoutes, ways: t => [...stopRoutes.ways(t), { send: () => new Promise(resolve => setTimeout(resolve, byKey, 'stopped')) }] })
    press()
    await past(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'stopped', otherPrinter: 'oak' })
  })

  it.each([
    ['the address, its key, then the stranger', 20, 40, 300],
    ['its key, the address, then the stranger', 40, 20, 300],
    ['the address, the stranger who has it taken back, then its key', 20, 400, 200]
  ])('its own key has said so, in the order %s: "Stopped", with the stranger named beside it', async (_, byAddress, byKey, stranger) => {
    const after = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    // Answers that were on their way already when the press ended.
    useStopRoutes({
      ...stopRoutes,
      ways: () => [
        { send: async () => { await after(byKey); return 'stopped' } },
        { send: async (_signal, report) => { await after(byAddress); report?.named?.(HERE, 'hazel'); report?.from?.(HERE); return 'stopped' } },
        { send: async (_signal, report) => { await after(stranger); report?.named?.(HERE, 'oak', 'oak'); return 'lost' } }
      ]
    })
    press()
    await past(30)
    expect(stopState.phase).toBe('stopped')
    await past(220)
    if (byKey > stranger) expect(stopState).toMatchObject(careful)
    await past(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'stopped', socketOther: true, there: 'oak' })
  })

  it.each([
    ['answers last', 200, 100],
    ['answers first', 100, 200]
  ])('two addresses the list has only now: one with two printers %s, and the other one\'s word counts', async (_, doubted, sure) => {
    page.listed = ['192.168.1.61', '192.168.1.62']
    // Asked again, the first one is somebody else.
    requests.at = { '192.168.1.61': { who: ['oak', 'hazel'], stops: doubted }, '192.168.1.62': { who: ['', 'hazel'], stops: sure } }
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('stopped')
    expect(stopState.phase).toBe('stopped')
  })

  it('an address the list has only now, where two printers name themselves: its answer alone is not "Stopped"', async () => {
    page.listed = ['192.168.1.61']
    requests.at = { '192.168.1.61': { who: ['oak', 'hazel'], stops: 100 } }
    const outcome = press()
    await past(CANCEL_AFTER_MS)
    expect(outcome.is).toBe('failed')
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: '192.168.1.61' })
  })

  it('a way by the printer\'s own key is its own proof: still "Stopped"', async () => {
    Object.assign(requests, { answered: 'who', who: 'oak' })
    at(SOCKET, names('hazel'))
    useStopRoutes({ ...stopRoutes, ways: t => [...stopRoutes.ways(t), { send: () => new Promise(resolve => setTimeout(resolve, 200, 'stopped')) }] })
    const outcome = press()
    await past(20)
    expect(stopState).toMatchObject(careful)
    await past(200)
    expect(stopState.phase).toBe('stopped')
    expect(outcome.is).toBe('stopped')
  })
})

describe('over http nothing secret leaves', () => {
  const SIGN_IN = { Authorization: 'Bearer word' }
  it.each([
    ['refuses to say who it is', (): ReturnType<ReturnType<typeof names>> => ({ error: { code: -32602, message: 'Unauthorized' } }), 'refused'],
    ['says it is this one', names('hazel'), 'stopped']
  ])('to a printer that %s, though there is a sign-in for it', async (_, says, answer) => {
    at(SOCKET, says)
    const ends = new AbortController()
    const opening = openLine(HERE, ends.signal, true, SIGN_IN)
    await past(5)
    const line = await opening
    const who = line!.who(['hazel'])
    await past(5)
    const stop = line!.stop(undefined, (await who).verdict === 'match')
    await past(5)
    expect(await stop).toBe(answer)
    expect(FakeSocket.all[0].sent.map(c => c.method)).toEqual(['server.muon.identity', 'printer.emergency_stop'])
    expect(JSON.stringify(FakeSocket.all[0].sent)).not.toContain('word')
    ends.abort()
  })
})

describe('it takes nothing from the other ways', () => {
  it('never opens: the same words at the same times, and closed at the end', async () => {
    press()
    await past(FAIL_AFTER_MS - 50)
    expect(stopState.phase).toBe('sending')
    await past(100)
    expect(stopState).toMatchObject({ phase: 'failed', trying: true })
    await past(CANCEL_AFTER_MS)
    expect(stopState).toMatchObject({ phase: 'failed', trying: false })
    expect(FakeSocket.all.map(s => s.readyState)).toEqual([3])
  })

  it('opens after the press has ended: nothing goes out', async () => {
    press()
    await past(CANCEL_AFTER_MS + 50)
    const [socket] = FakeSocket.all
    // The browser had its opening on the way already.
    socket.readyState = 1
    socket.onopen?.()
    await past(5000)
    expect(socket.sent).toEqual([])
    expect(socket.readyState).toBe(3)
  })

  it('confirmed by another way while it is still being made: closed, and nothing goes out', async () => {
    requests.answered = true
    const outcome = press()
    await past(20)
    expect(outcome.is).toBe('stopped')
    FakeSocket.all[0].open(names('hazel'))
    await past(20)
    expect(sent()).toEqual([])
    expect(FakeSocket.all[0].readyState).toBe(3)
  })

  it('sent and not answered: closed when the press ends, and never sent again', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? names('hazel')(method) : undefined)
    press()
    await past(CANCEL_AFTER_MS - 50)
    expect(FakeSocket.all.map(s => s.readyState)).toEqual([1])
    await past(100)
    expect(FakeSocket.all.map(s => s.readyState)).toEqual([3])
    await past(20_000)
    expect(sent()).toEqual([SOCKET])
  })

  it('the browser opens none: the others go as ever', async () => {
    vi.stubGlobal('WebSocket', class { constructor () { throw new DOMException('no', 'SecurityError') } })
    requests.answered = true
    const outcome = press()
    await past(20)
    expect(outcome.is).toBe('stopped')
    expect(requests.stops).toEqual([`${HERE}/printer/emergency_stop`])
  })

  it('it fails: not tried again in this press, while the requests are', async () => {
    press()
    FakeSocket.all[0].close()
    await past(3000)
    expect(FakeSocket.all).toHaveLength(1)
    requests.answered = true
    await past(CANCEL_AFTER_MS)
  })
})

it('a stop that left over it and was not answered is still owed an answer: Try again goes to that printer again', async () => {
  let sends = 0
  useStopRoutes({
    ...stopRoutes,
    whoIsAt: () => new Promise(resolve => setTimeout(resolve, 100, { who: 'other', name: 'Hazel', id: 'hazel' })),
    ways: ({ alsoBy }) => alsoBy !== 'oak'
      ? []
      : [
          { also: true, send: async () => 'refused' },
          { also: true, line: true, send: async (_signal, report) => { sends++; report?.sent(); report?.over?.(); return 'lost' } }
        ]
  })
  press({ id: null, alsoBy: 'oak' })
  await past(CANCEL_AFTER_MS + 50)
  expect(sends).toBe(1)
  tryStopAgain()
  await past(50)
  expect(sends).toBe(2)
})

describe('a further press', () => {
  it('opens a new one, and the stop goes again', async () => {
    at(SOCKET, method => method === 'server.muon.identity' ? names('hazel')(method) : undefined)
    press()
    await past(20)
    tryStopAgain()
    await past(20)
    expect(sent()).toEqual([SOCKET, SOCKET])
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('does not start a young one over: both stops go on it once it opens', async () => {
    press()
    await past(HANGS_AFTER_MS - 100)
    tryStopAgain()
    expect(FakeSocket.all).toHaveLength(1)
    FakeSocket.all[0].open(names('hazel'))
    await past(20)
    expect(stopState.phase).toBe('stopped')
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('starts one over that has hung for a second, and there is never a moment with none', async () => {
    press()
    await past(HANGS_AFTER_MS + 10)
    const [hanging] = FakeSocket.all
    const close = vi.spyOn(hanging, 'close').mockImplementation(function (this: FakeSocket) {
      expect(FakeSocket.all).toHaveLength(2)
      FakeSocket.prototype.close.call(hanging)
    })
    tryStopAgain()
    expect(close).toHaveBeenCalledTimes(1)
    FakeSocket.all[1].open(names('hazel'))
    await past(20)
    expect(stopState.phase).toBe('stopped')
  })

  it('leaves a hanging one alone where closing it does not let the next one go', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15' })
    press()
    await past(HANGS_AFTER_MS + 10)
    tryStopAgain()
    expect(FakeSocket.all.map(s => s.readyState)).toEqual([0])
    expect(makeWay).toHaveBeenCalledWith(SOCKET, expect.any(Promise), null)
  })

  it('a press after the connection has opened and said who it is asks afresh, on a connection of its own: what was said before holds nothing', async () => {
    let who = 'hazel'
    const says = (method: string) => method === 'server.muon.identity' ? { result: { endpoint_id: who } } : undefined
    at(SOCKET, says)
    press()
    await past(20)
    expect(sent()).toEqual([SOCKET])
    who = 'oak'
    tryStopAgain()
    await past(20)
    expect(FakeSocket.all).toHaveLength(2)
    expect(FakeSocket.all[1].sent.map(c => c.method)).toEqual(['server.muon.identity'])
    expect(sent()).toEqual([SOCKET])
  })

  it('one press ends and the other goes on: the connection they share stays for the other', async () => {
    press()
    await past(500)
    tryStopAgain()
    await past(CANCEL_AFTER_MS - 400)
    expect(FakeSocket.all.map(s => s.readyState)).toEqual([0])
    FakeSocket.all[0].open(names('hazel'))
    await past(20)
    expect(sent()).toEqual([SOCKET])
    expect(stopState.phase).toBe('stopped')
  })
})

describe('a printer that was set up afresh: a new id, at its own address and by its own name (KAN-14344)', () => {
  /** What answers at the address now, over both ways. */
  const answers = (id: string, name: string) => {
    Object.assign(requests, { answered: true, who: id, called: name })
    at(SOCKET, names(id, name))
  }
  const oldStillListed: Array<[string, () => void]> = [
    ['a search on this page found it under its old id before', () => { discoveryState.found = [{ endpointId: 'hazel', host: 'hazel.local', aliases: [] }] as never }],
    ['the nearby list still has its old id', () => { discoveryState.cloud = [{ printerId: 'hazel', name: 'Hazel', localAddrs: [] }] as never }],
    ['the account still lists its old id as online', () => { cloudState.printers = [{ id: 'hazel', name: 'Hazel', online: true }] as never }]
  ]
  afterEach(() => {
    discoveryState.found = []
    cloudState.printers = []
  })

  type Press = [string, Partial<StopTarget>, () => void]
  const presses: Press[] = [
    ['its card, and nothing shows the old id', { moved: true }, () => {}],
    ['its page, connected to that address', {}, () => {}],
    ...oldStillListed.map(([how, list]): Press => [`its card, though ${how}`, { moved: true }, list]),
    ['its page, not connected', { apiUrl: '' }, () => {}]
  ]
  it.each(presses)('%s: the stop goes there by both ways, and it is not called stopped', async (_, over, list) => {
    answers('new-id', 'Hazel')
    list()
    const outcome = press(over)
    await past(CANCEL_AFTER_MS)
    expect(requests.stops).toEqual([`${HERE}/printer/emergency_stop`])
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
    const words = agreedWords({ ...stopState })
    expect(`${words?.title} ${words?.detail}`).toBe("Hazel: not confirmed. Use the stop on the printer's screen if it shows one, or switch it off at the power. It may have been set up afresh: add it again afterwards.")
  })

  // Being listed, or online in the account, proves nothing in a press: at its own saved address an id saved nowhere here
  // gets the stop whatever name it gives. Its name decides the words only.
  const plainly = "Hazel: not confirmed. Use the stop on the printer's screen if it shows one, or switch it off at the power."
  const strangers: Array<[string, string, string]> = [
    ['by another name', 'Birch', "Hazel: not confirmed. A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power."],
    ['by no name', '', plainly],
    ['by a name every printer has', 'Muon M1', plainly]
  ]
  const openings: Array<[string, Partial<StopTarget>]> = [['its card', { moved: true }], ['its page, not connected', { apiUrl: '' }]]
  const stranger = strangers.flatMap(([how, name, said]) => openings.map(([from, over]): [string, string, string, string, Partial<StopTarget>] => [how, from, name, said, over]))
  it.each(stranger)('an id saved nowhere answers there %s, pressed from %s, while the old id is still listed: the stop goes there by both ways, never "Stopped"', async (_, _from, name, said, over) => {
    answers('new-id', name)
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', online: true }] as never
    const outcome = press(over)
    await past(CANCEL_AFTER_MS)
    expect(requests.stops).toEqual([`${HERE}/printer/emergency_stop`])
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('failed')
    const words = agreedWords({ ...stopState })
    expect(`${words?.title} ${words?.detail}`).toBe(said)
    if (said === plainly) expect(`${words?.title} ${words?.detail}`).not.toContain('different printer')
  })

  it.each([
    ['by its own name, with an id that is known here', 'Hazel', true]
  ])('one that answers there %s, while the old id is still listed: nothing goes there, as before', async (_, name, known) => {
    answers('new-id', name)
    for (const over of [{ moved: true }, { apiUrl: '' }]) {
      cloudState.printers = [{ id: 'hazel', name: 'Hazel', online: true }, ...(known ? [{ id: 'new-id', name: 'Hazel' }] : [])] as never
      press(over)
      await past(CANCEL_AFTER_MS)
      expect(requests.stops).toEqual([])
      expect(sent()).toEqual([])
    }
  })

  it('at another address it was saved at too, the target having one of its own: nothing goes there, as before', async () => {
    const THERE = 'http://192.168.1.44'
    page.config.instances = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Hazel', apiUrl: THERE, endpointId: 'hazel' }]
    Object.assign(requests, { answered: true, who: 'new-id', called: 'Hazel', only: THERE })
    at('ws://192.168.1.44/websocket', names('new-id', 'Hazel'))
    press()
    await past(CANCEL_AFTER_MS)
    expect(requests.stops).toEqual([])
    expect(sent()).toEqual([])
  })
})

describe('the page\'s own attempt at the same address', () => {
  it('is asked to make room, for as long as this one is being made', async () => {
    press()
    expect(makeWay).toHaveBeenCalledTimes(1)
    expect(makeWay).toHaveBeenCalledWith(SOCKET, expect.any(Promise), HANGS_AFTER_MS)
    const over = vi.fn()
    makeWay.mock.calls[0][1].then(over)
    await past(500)
    expect(over).not.toHaveBeenCalled()
    FakeSocket.all[0].open(names('hazel'))
    await past(0)
    expect(over).toHaveBeenCalled()
  })

  it('that cannot be asked costs no stop', async () => {
    makeWay.mockImplementation(() => { throw new Error('no') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    at(SOCKET, names('hazel'))
    const outcome = press()
    await past(20)
    expect(outcome.is).toBe('stopped')
  })
})

describe('the other addresses it is known by', () => {
  const THERE = 'http://192.168.1.44'
  const OTHER = 'ws://192.168.1.44/websocket'
  beforeEach(() => { page.config.instances = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Hazel', apiUrl: THERE, endpointId: 'hazel' }] })

  it('get it on the same connection on which the printer said it is this one', async () => {
    at(OTHER, names('hazel'))
    const outcome = press()
    await past(20)
    expect(sent()).toEqual([OTHER])
    expect(outcome.is).toBe('stopped')
  })

  it('another printer there gets nothing', async () => {
    at(OTHER, names('oak', 'Oak'))
    press()
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([])
  })

  it('a silent one that was another printer\'s gets nothing', async () => {
    noteAnotherThere(THERE, 'oak')
    at(OTHER, () => undefined)
    press()
    await past(CANCEL_AFTER_MS)
    expect(sent()).toEqual([])
  })

  it('no more than four are being made beside the printer\'s own, which goes first', async () => {
    page.known = Array.from({ length: 9 }, (_, i) => `192.168.1.${100 + i}`)
    press()
    await past(50)
    const being = () => FakeSocket.all.filter(s => s.readyState === 0).map(s => s.url)
    expect(being()[0]).toBe(SOCKET)
    expect(being()).toHaveLength(1 + BESIDE_AT_ONCE)
    await past(1600)
    expect(being()).toHaveLength(1 + BESIDE_AT_ONCE)
    expect(FakeSocket.all).toHaveLength(1 + 2 * BESIDE_AT_ONCE)
  })

  it('a press that is not confirmed and goes on trying takes no place of another printer\'s stop: that one goes at once (KAN-14331)', async () => {
    page.known = Array.from({ length: 9 }, (_, i) => `192.168.1.${100 + i}`)
    page.config.instances = [{ name: 'Hazel', apiUrl: HERE, endpointId: 'hazel' }, { name: 'Oak', apiUrl: 'http://oak.local', endpointId: 'oak' }]
    // Every stop is taken, and nobody says who they are.
    Object.assign(requests, { answered: true, who: '' })
    press()
    await past(3000)
    expect(stopState).toMatchObject({ phase: 'failed', trying: true })
    expect(requests.stops.length).toBeGreaterThan(2)
    page.known = []
    press({ id: 'oak', apiUrl: 'http://oak.local', name: 'Oak' })
    expect(FakeSocket.all.at(-1)!.url).toBe('ws://oak.local/websocket')
    await past(1)
    expect(requests.stops).toContain('http://oak.local/printer/emergency_stop')
  })

  it('its own address, where another printer named itself last, is asked first on it', async () => {
    noteAnotherThere(HERE, 'oak')
    at(SOCKET, names('hazel'))
    const outcome = press()
    await past(20)
    expect(sent()).toEqual([SOCKET])
    expect(outcome.is).toBe('stopped')
  })
})
