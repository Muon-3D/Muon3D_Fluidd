import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stopRoutes } from '../stop-ways'
import { forgetAddresses, noteAnotherThere, noteSeen, useAliases } from '../connection-proof'
import type { StopTarget } from '../emergency-stop'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { cloudState } from '@/services/muon-cloud/state'
import { deferred } from '@/services/muon-cloud/deferred-open'
import store from '@/store'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens(true)

// KAN-12607: every other way to the printer, what each one sends, and that no sign-in goes anywhere new.

const m = vi.hoisted(() => ({
  post: vi.fn(),
  defaults: { baseURL: 'http://hazel.local', headers: { common: {} as Record<string, string> } },
  lanFetch: vi.fn(),
  permission: vi.fn(),
  open: vi.fn(),
  held: vi.fn(),
  access: vi.fn(),
  postOnce: vi.fn(),
  identity: vi.fn(),
  known: vi.fn(),
  background: vi.fn(),
  wants: vi.fn(),
  instances: [] as Array<{ apiUrl: string, endpointId?: string, mdnsHost?: string }>
}))
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }))
const named = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/router', () => ({ default: { currentRoute: route } }))
vi.mock('@/services/printer-pages', () => ({ isActiveSlug: () => false, isForeignSlug: () => false, resolveSlug: () => null, pageTarget: () => ({ target: null, lost: false }), plainHostsOnPage: (): string[] => [], unsavedFor: () => named.list[0] ?? null }))
vi.mock('@/store', () => ({ default: { state: { config: { apiUrl: '', instances: [] } }, getters: { get 'config/getInstances' () { return m.instances } } } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { post: m.post, defaults: m.defaults } }))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], config: { relay_url: 'https://relay.test' } },
  heldConnection: m.held,
  accessForStop: m.access
}))
vi.mock('@/services/muon-cloud/discovery', () => ({ discoveryState: { cloud: [] }, refreshCloudNearby: async () => {}, lanFetch: m.lanFetch, localNetworkPermission: m.permission }))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({ cloudRouteOpen: m.open }))
vi.mock('@/services/muon-cloud/identity-check', () => ({ verifyLocalIdentity: m.identity }))
vi.mock('@/services/muon-cloud/iroh', () => ({ postOnce: m.postOnce }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: m.known }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: m.background, wantsBluetoothFor: m.wants }))

const STOP = '/printer/emergency_stop'
const ok = () => new Response(JSON.stringify({ result: 'ok' }))
const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: 'hazel', apiUrl: 'http://hazel.local', name: 'Hazel', store: { state: {} }, ...over })
const signal = () => new AbortController().signal
/** Sends over every way there is, and gives what each came to. */
const all = (t: StopTarget, s = signal()) => Promise.all(stopRoutes.ways(t).map(way => way.send(s).catch(() => 'lost')))

beforeEach(() => {
  m.defaults.baseURL = 'http://hazel.local'
  m.defaults.headers.common = {}
  m.instances = []
  m.post.mockResolvedValue({ status: 200, data: { result: 'ok' } })
  m.lanFetch.mockImplementation(async () => ok())
  m.permission.mockResolvedValue('granted')
  m.open.mockReturnValue(false)
  m.held.mockReturnValue(null)
  m.known.mockReturnValue([])
  m.background.mockReturnValue(false)
  m.wants.mockReturnValue(false)
  m.identity.mockResolvedValue({ verdict: 'match' })
})

afterEach(() => {
  vi.resetAllMocks()
  printerTransportBinding.remote = false
  cloudState.printers = []
})

describe('the address Control has open', () => {
  const first = () => stopRoutes.ways(target({ id: null }))[0].send

  it('gets a POST from the page\'s own HTTP client, at once and without signing anyone out', async () => {
    await expect(first()(signal())).resolves.toBe('stopped')
    expect(m.post).toHaveBeenCalledOnce()
    expect(m.post).toHaveBeenCalledWith(STOP, undefined, expect.objectContaining({ urgent: true, withAuth: false }))
    expect(m.lanFetch).not.toHaveBeenCalled()
  })

  it('a sign-in that ran out is refreshed and tried again, then the printer is asked as someone nearby', async () => {
    m.defaults.headers.common.Authorization = 'Bearer old'
    m.post.mockResolvedValue({ status: 401, data: null })
    await expect(first()(signal())).resolves.toBe('stopped')
    expect(m.post.mock.calls.map(c => c[2].urgent)).toEqual([true, false])
    const [url, init] = m.lanFetch.mock.calls[0]
    expect(url).toBe(`http://hazel.local${STOP}`)
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' })
    expect(init.headers).toBeUndefined()
  })

  it.each([
    ['is on another printer', () => { m.defaults.baseURL = 'http://oak.local' }],
    ['goes through Muon3D', () => { printerTransportBinding.remote = true }]
  ])('refused, and the page %s by then: the second try still goes to this address, with no sign-in', async (_, moves) => {
    m.defaults.headers.common.Authorization = 'Bearer old'
    m.post.mockImplementation(async () => { moves(); return { status: 401, data: null } })
    await expect(first()(signal())).resolves.toBe('stopped')
    // The page's client would have sent the second one wherever the page is now.
    expect(m.post).toHaveBeenCalledOnce()
    expect(m.lanFetch.mock.calls.map(c => c[0])).toEqual([`http://hazel.local${STOP}`])
    expect(m.lanFetch.mock.calls[0][1].headers).toBeUndefined()
  })

  it.each([
    [200, '<html>a hotel sign-in page</html>', 'error'],
    [503, { error: { message: 'Klippy Host not connected' } }, 'error'],
    [200, { result: 'ok' }, 'stopped']
  ] as const)('only Moonraker\'s own answer counts as stopped: %s %j', async (status, data, answer) => {
    m.post.mockResolvedValue({ status, data })
    await expect(first()(signal())).resolves.toBe(answer)
  })

  it('refused with and without a sign-in is refused', async () => {
    m.post.mockResolvedValue({ status: 403, data: null })
    m.lanFetch.mockImplementation(async () => new Response('{}', { status: 403 }))
    await expect(first()(signal())).resolves.toBe('refused')
  })

  it('no sign-in goes to a printer the page is not open on: moved on, or refused at its door', async () => {
    m.defaults.baseURL = 'http://oak.local'
    m.defaults.headers.common.Authorization = 'Bearer oak'
    await all(target())
    m.defaults.baseURL = 'http://hazel.local'
    await all(target({ store: null }))
    expect(m.post).not.toHaveBeenCalled()
    expect(m.lanFetch).toHaveBeenCalledTimes(2)
    for (const [, init] of m.lanFetch.mock.calls) expect(init.headers).toBeUndefined()
  })
})

describe('a plain address seen from an https page', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('still gets the stop, with no sign-in on it or on the question before it', async () => {
    vi.stubGlobal('location', new URL('https://control.example/'))
    m.defaults.headers.common.Authorization = 'Bearer key'
    await all(target({ moved: true, store: null }))
    expect(m.identity.mock.calls[0][3]).toBeUndefined()
    expect(m.lanFetch.mock.calls.map(c => c[0])).toEqual([`http://hazel.local${STOP}`])
    expect(m.lanFetch.mock.calls[0][1].headers).toBeUndefined()
  })
})

describe('Muon3D and Bluetooth', () => {
  const managed = () => target({ apiUrl: 'https://muon-cloud.invalid', id: 'HAZEL' })

  it('goes over the held connection and a new Muon3D one, together', async () => {
    const fetch = vi.fn(async () => ok())
    cloudState.printers = [{ id: 'hazel' }] as never
    m.held.mockResolvedValue({ fetch })
    m.open.mockReturnValue(true)
    m.access.mockResolvedValue({ relay_url: 'https://relay.test' })
    m.postOnce.mockImplementation(async () => ok())
    // The last way reads the nearby list again, and here it names no address (KAN-12781).
    await expect(all(managed())).resolves.toEqual(['stopped', 'stopped', 'lost'])
    expect(m.held).toHaveBeenCalledWith('hazel')
    expect(fetch).toHaveBeenCalledWith(STOP, expect.objectContaining({ method: 'POST' }), undefined, undefined)
    expect(m.postOnce).toHaveBeenCalledWith('https://relay.test', 'hazel', 'cloud', STOP, expect.anything(), undefined, undefined)
    // The placeholder address is never dialled.
    expect(m.post).not.toHaveBeenCalled()
    expect(m.lanFetch).not.toHaveBeenCalled()
  })

  it('uses the Bluetooth link kept up beside a local connection', async () => {
    m.background.mockReturnValue(true)
    m.postOnce.mockImplementation(async () => ok())
    await all(target())
    expect(m.postOnce).toHaveBeenCalledOnce()
    expect(m.postOnce).toHaveBeenCalledWith('https://relay.test', 'hazel', 'bluetooth', STOP, expect.anything(), undefined, undefined)
  })

  it('sends nothing when the connection only comes up after the press was given up on', async () => {
    const fetch = vi.fn(async () => ok())
    const abort = new AbortController()
    m.held.mockReturnValue(new Promise(resolve => setTimeout(() => resolve({ fetch }), 5)))
    const sending = all(managed(), abort.signal)
    abort.abort()
    await expect(sending).resolves.toEqual(['lost', 'lost'])
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('another address the printer is known by', () => {
  const managed = () => target({ apiUrl: 'https://muon-cloud.invalid' })

  it('is asked who it is first, and stopped with no sign-in', async () => {
    m.known.mockReturnValue(['192.168.1.20'])
    m.instances = [{ apiUrl: 'https://hazel.example', endpointId: 'HAZEL' }, { apiUrl: 'http://oak.local', endpointId: 'oak' }]
    await all(managed())
    expect(m.identity.mock.calls.map(c => c[0])).toEqual(['https://hazel.example', 'http://192.168.1.20'])
    expect(m.lanFetch.mock.calls.map(c => c[0])).toEqual([`https://hazel.example${STOP}`, `http://192.168.1.20${STOP}`])
    for (const [, init] of m.lanFetch.mock.calls) expect(init).toMatchObject({ credentials: 'omit' })
    for (const [, init] of m.lanFetch.mock.calls) expect(init.headers).toBeUndefined()
  })

  it('is also the name kept with an entry saved at a numeric address, beside that address (KAN-13896)', async () => {
    m.instances = [{ apiUrl: 'http://192.168.1.20', endpointId: 'hazel', mdnsHost: 'muon-hazel-1a2b.local' }]
    await all(managed())
    expect(m.lanFetch.mock.calls.map(c => c[0])).toEqual([`http://192.168.1.20${STOP}`, `http://muon-hazel-1a2b.local${STOP}`])
  })

  it.each(['mismatch', 'unknown'])('is left alone when the printer there is a %s', async verdict => {
    m.known.mockReturnValue(['192.168.1.20'])
    m.identity.mockResolvedValue({ verdict })
    await all(managed())
    expect(m.lanFetch).not.toHaveBeenCalled()
  })
})

describe('a stop before any route is open, on a page that names no printer (KAN-12763)', () => {
  const entry = { apiUrl: 'https://abc.muonlan.net', endpointId: 'hazel', name: 'Hazel' }
  const state = () => store.state.config as unknown as { apiUrl: string, instances: unknown[] }

  afterEach(() => {
    deferred.printer = null
    state().apiUrl = ''
    state().instances = []
  })

  it('goes to the printer the page could not start on, by its id, so Muon3D carries it', () => {
    state().instances = [entry]
    deferred.printer = entry as never
    m.open.mockReturnValue(true)
    const found = stopRoutes.pagePrinter()
    expect(found).toMatchObject({ id: 'hazel', apiUrl: '' })
    expect(stopRoutes.ways(found!).length).toBeGreaterThanOrEqual(2)
  })

  it('is not used once something is open, or once the printer has been removed', () => {
    deferred.printer = entry as never
    expect(stopRoutes.pagePrinter()).toBeUndefined()
    state().instances = [entry]
    state().apiUrl = 'http://elsewhere.local'
    expect(stopRoutes.pagePrinter()).toBeUndefined()
  })
})

describe('a stop on the page of a printer only the service’s list knows', () => {
  afterEach(() => {
    route.params = {}
    named.list = []
  })

  it('goes to the printer the address stands for, at its secure name; with none, to nothing', () => {
    route.params = { printer: 'hazel-1234' }
    expect(stopRoutes.pagePrinter()).toBeNull()
    named.list = [{ id: 'hazel', name: 'Hazel 1234', secureName: 'abcdefghijklmnopqrst.muonlan.net' }]
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: 'hazel', apiUrl: 'https://abcdefghijklmnopqrst.muonlan.net' })
  })
})

describe('saying that the stop is leaving (KAN-12607)', () => {
  it('the held connection, Muon3D and Bluetooth leave that to the send itself, after their dials', async () => {
    const never = () => new Promise<never>(() => {})
    const fetch = vi.fn(never)
    m.held.mockReturnValue({ fetch })
    m.open.mockReturnValue(true)
    m.access.mockResolvedValue({ relay_url: 'https://relay.test' })
    m.background.mockReturnValue(true)
    m.postOnce.mockImplementation(never)
    const report = { sent: vi.fn(), refused: vi.fn() }
    for (const way of stopRoutes.ways(target({ apiUrl: '', store: null }))) way.send(signal(), report).catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(report.sent).not.toHaveBeenCalled()
    expect(fetch.mock.calls.map(c => (c as unknown[])[3])).toEqual([report.sent])
    expect(m.postOnce.mock.calls.map(c => c[5])).toEqual([report.sent, report.sent])
  })
})

describe('another address, saying that the stop is leaving (KAN-12607)', () => {
  it.each([['match', 1], ['mismatch', 0]])('only once the printer there has said it is this one: %s', async (verdict, times) => {
    m.known.mockReturnValue(['192.168.1.20'])
    m.identity.mockResolvedValue({ verdict })
    const report = { sent: vi.fn(), refused: vi.fn() }
    await Promise.all(stopRoutes.ways(target({ apiUrl: 'https://muon-cloud.invalid' })).map(way => way.send(signal(), report).catch(() => {})))
    expect(report.sent).toHaveBeenCalledTimes(times as number)
  })
})

describe('after an open that broke off, with a printer the page could not start on (KAN-12956)', () => {
  afterEach(() => { deferred.printer = null; deferred.opening = null })

  it('the stop is for the one asked for last', () => {
    store.state.config.apiUrl = ''
    deferred.printer = { endpointId: 'pine', name: 'Pine' } as never
    ;(store.state.config as any).instances = [{ apiUrl: 'http://pine.local', endpointId: 'pine' }]
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: 'pine' })
    deferred.opening = { id: 'alder', name: 'Alder' }
    expect(stopRoutes.pagePrinter()).toMatchObject({ id: 'alder', name: 'Alder' })
    ;(store.state.config as any).instances = []
  })
})

describe('a silent or locked address the printer was seen at (KAN-13215)', () => {
  const HERE = 'http://hazel.local'
  const moved = () => target({ moved: true })
  const press = () => {
    const report = { sent: vi.fn(), refused: vi.fn(), unsure: vi.fn() }
    const answers: unknown[] = []
    for (const way of stopRoutes.ways(moved())) way.send(signal(), report).then(a => answers.push(a), () => {})
    return { report, answers }
  }
  const stops = () => m.lanFetch.mock.calls.map(c => c[0])
  /** Answers only when the question's own time is up. */
  const silent = (verdict: string) => (_url: string, _ids: unknown, timeout: number) => new Promise(resolve => setTimeout(() => resolve({ verdict }), timeout))

  beforeEach(() => { forgetAddresses(); vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each(['unknown', 'refused'])('gets the stop within 1.5 s, never counted as stopped (%s)', async verdict => {
    noteSeen('hazel', HERE)
    m.identity.mockImplementation(silent(verdict))
    const { report, answers } = press()
    await vi.advanceTimersByTimeAsync(1499)
    expect(stops()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(stops()).toEqual([`${HERE}${STOP}`])
    expect(report.unsure).toHaveBeenCalledWith(HERE)
    expect(answers).not.toContain('stopped')
  })

  it('gets nothing once another printer has answered there', async () => {
    noteSeen('hazel', HERE)
    noteAnotherThere(HERE)
    m.identity.mockImplementation(silent('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it('gets nothing once another printer answered at its number, learnt to be the same machine only later', async () => {
    noteAnotherThere('http://192.168.1.20')
    noteSeen('hazel', HERE)
    noteAnotherThere('http://192.168.1.20')
    useAliases(address => address === HERE ? ['http://192.168.1.20'] : [])
    m.identity.mockImplementation(silent('refused'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
    useAliases(() => [])
  })

  it.each([
    ['another printer that is known here', ['oak']],
    ['an id nobody here knows', []]
  ])('one that answers that it has no identity to give gets it, though %s named itself last', async (_, known) => {
    cloudState.printers = known.map(id => ({ id })) as never
    noteAnotherThere(HERE, 'oak')
    m.identity.mockResolvedValue({ verdict: 'unknown', cannot: true })
    press()
    await vi.advanceTimersByTimeAsync(10)
    expect(stops()).toEqual([`${HERE}${STOP}`])
  })

  it("a kept key's own way to that address sends nothing to one that cannot say who it is: its answer would be taken for that key's printer (KAN-13412)", async () => {
    m.identity.mockResolvedValue({ verdict: 'unknown', cannot: true })
    const ways = stopRoutes.ways(target({ id: null, alsoBy: 'oak', moved: true }))
    expect(ways.length).toBeGreaterThan(0)
    for (const way of ways) way.send(signal(), { sent: vi.fn(), refused: vi.fn() }).catch(() => {})
    await vi.advanceTimersByTimeAsync(10)
    expect(ways.every(way => way.also)).toBe(true)
    expect(stops()).toEqual([])
  })

  it('the address that served this page is its own proof: it is never asked first', () => {
    cloudState.printers = [{ id: 'oak' }] as never
    for (const at of [HERE, location.origin]) noteAnotherThere(at, 'oak')
    expect([HERE, location.origin].map(at => stopRoutes.anotherLastAt!('hazel', at))).toEqual([true, false])
  })

  it('never seen there, is only asked', async () => {
    m.identity.mockImplementation(silent('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(m.identity).toHaveBeenCalled()
    expect(stops()).toEqual([])
  })
})

describe('a saved address where nobody was heard yet (KAN-14048)', () => {
  const config = store.state.config as unknown as { instances: unknown[] }
  const save = (...entries: Array<{ apiUrl: string, endpointId?: string }>) => {
    m.instances = entries
    config.instances = entries
  }
  const press = () => {
    const report = { sent: vi.fn(), refused: vi.fn(), unsure: vi.fn(), shut: vi.fn() }
    const answers: unknown[] = []
    for (const way of stopRoutes.ways(target({ apiUrl: '' }))) way.send(signal(), report).then(a => answers.push(a), () => {})
    return { report, answers }
  }
  const stops = () => m.lanFetch.mock.calls.filter(c => String(c[0]).endsWith(STOP))
  const says = (verdict: string) => async () => ({ verdict })

  beforeEach(() => { forgetAddresses(); vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); config.instances = [] })

  it.each(['http://hazel.local', 'http://192.168.1.20', 'http://10.1.2.3', 'http://169.254.3.4', 'http://[fd00::2]', 'http://127.0.0.1:7125'])('%s, locked: gets the stop at 1.5 s, with nothing of the person, never counted', async apiUrl => {
    save({ apiUrl, endpointId: 'hazel' })
    // The page has a sign-in for this very address: none of it goes.
    m.defaults.baseURL = apiUrl
    m.defaults.headers.common.Authorization = 'Bearer hazel'
    m.identity.mockImplementation(says('refused'))
    m.lanFetch.mockImplementation(async () => new Response('{}', { status: 401 }))
    const { report, answers } = press()
    await vi.advanceTimersByTimeAsync(1499)
    expect(stops()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(stops().map(c => c[0])).toEqual([`${apiUrl}${STOP}`])
    // The question carries the page's sign-in; the blind stop does not.
    expect(m.identity.mock.calls[0][3]).toEqual({ Authorization: 'Bearer hazel' })
    const init = stops()[0][1]
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' })
    expect(init.headers).toBeUndefined()
    expect(report.unsure).toHaveBeenCalledWith(apiUrl)
    expect(report.shut).not.toHaveBeenCalled()
    expect(answers).not.toContain('refused')
    expect(answers).not.toContain('stopped')
  })

  it('an ok from there is not counted either', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' })
    m.identity.mockImplementation(says('unknown'))
    const { report, answers } = press()
    await vi.advanceTimersByTimeAsync(1500)
    expect(report.unsure).toHaveBeenCalledWith('http://hazel.local')
    expect(answers).not.toContain('stopped')
  })

  it.each(['http://203.0.113.5', 'http://hazel.example.net', 'http://hazel.tail1234.ts.net', 'http://100.64.1.2'])('%s is no home address: nothing', async apiUrl => {
    save({ apiUrl, endpointId: 'hazel' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it('another printer saved at that address under its own id: nothing', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' }, { apiUrl: 'http://hazel.local', endpointId: 'oak' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it('a locked printer that answers the question with the sign-in gets the confirmed send, with it', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' })
    m.defaults.headers.common.Authorization = 'Bearer hazel'
    m.identity.mockImplementation(async (...args: unknown[]) => ({ verdict: args[3] ? 'match' : 'refused' }))
    const { report } = press()
    await vi.advanceTimersByTimeAsync(1500)
    expect(stops()).toHaveLength(1)
    expect(stops()[0][1].headers).toEqual({ Authorization: 'Bearer hazel' })
    expect(report.unsure).not.toHaveBeenCalled()
  })

  it('another printer saved there as the name with a trailing dot: nothing', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' }, { apiUrl: 'http://hazel.local.', endpointId: 'oak' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it('another printer saved there as the number behind the name: nothing', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' }, { apiUrl: 'http://192.168.1.20:7125', endpointId: 'oak' })
    useAliases(address => address === 'http://hazel.local' ? ['http://192.168.1.20'] : [])
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
    useAliases(() => [])
  })

  it('another printer was heard there: nothing', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' })
    noteAnotherThere('http://hazel.local', 'oak')
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it.each(['http://172.16.0.1', 'http://172.31.255.255', 'http://[fe80::1]', 'http://[::1]', 'http://HAZEL.LOCAL', 'http://hazel.local.'])('%s is a home address: it gets the stop', async apiUrl => {
    save({ apiUrl, endpointId: 'hazel' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(1500)
    expect(stops()).toHaveLength(1)
  })

  it.each(['http://172.15.0.1', 'http://172.32.0.1', 'http://100.64.0.1', 'http://hazel.ddns.net'])('%s is outside the home ranges: nothing', async apiUrl => {
    save({ apiUrl, endpointId: 'hazel' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it.each([
    ['an entry that has been forgotten', { apiUrl: 'http://hazel.local', moved: true, lost: { apiUrl: 'http://hazel.local' } as never }],
    ['an entry without an id of its own', { id: null, alsoBy: 'hazel', apiUrl: '' }]
  ])('%s: no send where nobody was heard', async (_, over) => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' })
    m.identity.mockImplementation(says('unknown'))
    for (const way of stopRoutes.ways(target(over))) way.send(signal(), { sent: vi.fn(), refused: vi.fn() }).catch(() => {})
    await vi.advanceTimersByTimeAsync(10_000)
    expect(stops()).toEqual([])
  })

  it('an entry without an id there is no other printer', async () => {
    save({ apiUrl: 'http://hazel.local', endpointId: 'hazel' }, { apiUrl: 'http://hazel.local' })
    m.identity.mockImplementation(says('unknown'))
    press()
    await vi.advanceTimersByTimeAsync(1500)
    expect(stops()).toHaveLength(1)
  })
})

describe('each press dials anew (KAN-14048)', () => {
  const refusal = (code: number) => Object.assign(new Error('refused'), { kind: 'refused', code })
  const over = (id: string) => stopRoutes.ways(target({ id, apiUrl: '' }))
  const send = async (id: string, report?: unknown) => Promise.all(over(id).map(way => way.send(signal(), report as never).catch(() => 'lost')))

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); cloudState.account = null as never })

  it('Bluetooth chosen as the route: a dial of its own, once a press', async () => {
    m.wants.mockReturnValue(true)
    m.postOnce.mockImplementation(async () => ok())
    await send('bt-once')
    expect(m.postOnce).toHaveBeenCalledOnce()
    expect(m.postOnce.mock.calls[0].slice(1, 3)).toEqual(['bt-once', 'bluetooth'])
    await send('bt-once')
    expect(m.postOnce).toHaveBeenCalledTimes(2)
  })

  it('a key the printer does not know holds that way back for the rest of its press only: the next press dials it afresh', async () => {
    m.wants.mockReturnValue(true)
    m.postOnce.mockRejectedValue(refusal(0x040a))
    const ways = over('bt-unknown')
    const again = () => Promise.all(ways.map(way => way.send(signal(), undefined).catch(() => 'lost')))
    await again()
    await vi.advanceTimersByTimeAsync(1000)
    await again()
    expect(m.postOnce).toHaveBeenCalledOnce()
    await send('bt-unknown')
    expect(m.postOnce).toHaveBeenCalledTimes(2)
  })

  it('a removed key ends the way, as the printer\'s refusal', async () => {
    m.wants.mockReturnValue(true)
    m.postOnce.mockRejectedValue(refusal(0x0403))
    await expect(send('bt-revoked')).resolves.toContain('refused')
  })

  it('a session taken over is dialled again', async () => {
    m.wants.mockReturnValue(true)
    m.postOnce.mockRejectedValue(new Error('superseded'))
    await send('bt-superseded')
    await send('bt-superseded')
    expect(m.postOnce).toHaveBeenCalledTimes(2)
  })

  it('signed in: Muon3D is asked for a new grant though the list does not have the printer, and its no ends the way', async () => {
    cloudState.account = { id: 'me' } as never
    m.access.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }))
    const report = { sent: vi.fn(), refused: vi.fn(), absent: vi.fn(), over: vi.fn() }
    await send('not-listed', report)
    expect(m.access).toHaveBeenCalledOnce()
    expect(report.over).toHaveBeenCalledOnce()
    expect(report.refused).not.toHaveBeenCalled()
  })

  const reports = () => ({ sent: vi.fn(), refused: vi.fn(), absent: vi.fn(), over: vi.fn() })

  it.each([401, 403, 404])('a %i from the service ends the Muon3D way though its route was open, and is no refusal of the printer', async status => {
    cloudState.account = { id: 'me' } as never
    m.open.mockReturnValue(true)
    m.access.mockRejectedValue(Object.assign(new Error('no'), { status }))
    const report = reports()
    await send(`service-${status}`, report)
    expect(report.over).toHaveBeenCalledOnce()
    expect(report.refused).not.toHaveBeenCalled()
  })

  it.each([['a 500', 500], ['a network error', undefined]])('%s from the service does not end the Muon3D way', async (_, status) => {
    cloudState.account = { id: 'me' } as never
    m.open.mockReturnValue(true)
    m.access.mockRejectedValue(Object.assign(new Error('no'), { status }))
    const report = reports()
    await send(`again-${status}`, report)
    expect(report.over).not.toHaveBeenCalled()
  })

  it.each([
    ['another printer: nothing is dialled, and the way ends', 'oak', 0],
    ['this one, spelt otherwise: it is dialled', 'GRANT-FOR', 1],
    ['no printer: it is dialled', undefined, 1],
    ['no printer, as null: it is dialled', null, 1]
  ])('a grant from the service that names %s', async (_, named, times) => {
    cloudState.account = { id: 'me' } as never
    m.access.mockResolvedValue({ relay_url: 'https://relay.test', printer_id: named })
    m.postOnce.mockImplementation(async () => ok())
    const report = reports()
    const answers = await send('grant-for', report)
    expect(m.postOnce).toHaveBeenCalledTimes(times)
    expect(answers.includes('stopped')).toBe(times === 1)
    expect(report.over).toHaveBeenCalledTimes(1 - times)
    expect(report.refused).not.toHaveBeenCalled()
  })

  it('a grant that had run out: one new ask, the dial follows on it, and the other ways do not wait for it', async () => {
    cloudState.account = { id: 'me' } as never
    const fetch = vi.fn(async () => ok())
    m.held.mockResolvedValue({ fetch })
    m.wants.mockReturnValue(true)
    m.postOnce.mockImplementation(async () => ok())
    let grant!: (value: unknown) => void
    m.access.mockReturnValue(new Promise(resolve => { grant = resolve }))
    const sending = send('late-grant')
    await vi.advanceTimersByTimeAsync(10)
    expect(fetch).toHaveBeenCalled()
    expect(m.postOnce.mock.calls.map(c => c[2])).toEqual(['bluetooth'])
    grant({ relay_url: 'https://relay.test' })
    await sending
    expect(m.access).toHaveBeenCalledOnce()
    expect(m.postOnce.mock.calls.map(c => c[2])).toEqual(['bluetooth', 'cloud'])
  })
})
