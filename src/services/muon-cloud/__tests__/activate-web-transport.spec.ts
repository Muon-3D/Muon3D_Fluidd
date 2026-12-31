// KAN-9628: activateWebTransportPrinter, the real one: only what it reaches (the store, Fluidd's init, the socket, the
// http binding) is replaced, each by something the test can hold back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import Vue from 'vue'

const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)
vi.mock('@/store', () => {
  const config = { hostConfig: {}, apiUrl: '' }
  return { default: { state: { config }, dispatch: vi.fn(async (type: string, payload: { apiUrl: string }) => { if (type === 'config/onInitApiConfig') config.apiUrl = payload.apiUrl }) } }
})
const cloud = vi.hoisted(() => ({
  borrowCloudPrinter: vi.fn(),
  dropCloudConnection: vi.fn(),
  setActiveCloudPrinter: vi.fn(),
  printerName: vi.fn(() => 'Boxwood'),
  cloudState: { activePrinterId: null, printers: [] as { id: string }[] }
}))
vi.mock('../state', () => cloud)
vi.mock('../discovery', () => ({ pageReach: vi.fn(async () => 'reached'), isOwnHotspot: vi.fn(() => false), discoverPrinters: vi.fn(async () => {}), lookingAgain: () => '' }))
vi.mock('../wt-route', () => ({ holdLanSession: vi.fn(), plainBarred: vi.fn(async () => false) }))
const binding = vi.hoisted(() => ({ release: vi.fn(), bind: vi.fn() }))
vi.mock('@/services/managed-session/httpTransportBinding', () => ({
  bindHttpClientToPrinterTransport: binding.bind.mockImplementation(() => binding.release)
}))
vi.mock('@/services/muon-ble/link', () => ({
  wantsBluetoothFor: vi.fn(() => false),
  releaseBluetoothLink: vi.fn(async () => {}),
  stopUsingBluetoothFor: vi.fn(),
  useBluetoothFor: vi.fn(),
  leaveBluetoothRoute: vi.fn(),
  closeBackgroundBluetooth: vi.fn(async () => {})
}))

const discovery = await import('../discovery')
const { activateCloudPrinter, activateWebTransportPrinter, activateLocalPrinter, activationState, webTransportReopen } = await import('../activate')
const { localSession } = await import('../local-session')
const { deferred } = await import('../deferred-open')
const app = await import('@/store') as unknown as { default: { state: { config: { apiUrl: string } } } }
const { WT_API_URL } = await import('../origin')

const socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn(), adoptTransportSocket: vi.fn() }

function later<T> () {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((_resolve, _reject) => { resolve = _resolve; reject = _reject })
  return { promise, resolve, reject }
}

function transport (id = 'p1') {
  const identity = async () => new Response(JSON.stringify({ result: { endpoint_id: id } }), { status: 200 })
  return { fetch: vi.fn(identity), openWebSocket: vi.fn(async () => ({ close: vi.fn() })), close: vi.fn() }
}

const loaded = (connected = true) => ({ apiConfig: { apiUrl: WT_API_URL, socketUrl: 'x' }, apiConnected: connected, apiAuthenticated: true })
const boxwood = { printerId: 'p1', label: 'Boxwood' }

beforeEach(() => {
  vi.clearAllMocks()
  binding.bind.mockImplementation(() => binding.release)
  localSession.instance = null
  activationState.error = null
  ;(Vue as any).$socket = socket
  ;(Vue as any).$httpClient = {}
})

describe('Moonraker tokens of WebTransport printers', () => {
  it('each printer has its own token key, though they share one placeholder url', async () => {
    const { getters } = await import('@/store/config/getters')
    init.appInit.mockResolvedValue(loaded())
    const keys: string[] = []
    for (const id of ['p1', 'P2']) {
      await activateWebTransportPrinter({ printerId: id, label: id }, async () => transport(id) as any)
      const instance = init.appInit.mock.calls.at(-1)![0] as { apiUrl: string, authKey?: string }
      expect(instance.apiUrl).toBe(WT_API_URL)
      // What setInitApiConfig stores, and getTokenKeys reads.
      keys.push((getters as any).getTokenKeys({ apiUrl: instance.apiUrl, authKey: instance.authKey ?? '', discovered: false })['user-token'])
    }
    expect(init.appInit.mock.calls.map(c => (c[0] as { authKey?: string }).authKey)).toEqual(['wt:p1', 'wt:p2'])
    expect(keys[0]).not.toBe(keys[1])
  })
})

describe('activateWebTransportPrinter', () => {
  it('opens a printer over WebTransport as a local one: not the relay, not remote, session recorded', async () => {
    const t = transport()
    init.appInit.mockResolvedValue(loaded())
    expect(await activateWebTransportPrinter(boxwood, async () => t as any)).toBe(true)
    expect(binding.bind).toHaveBeenCalledWith(expect.anything(), t, { remote: false })
    expect(init.appInit).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: WT_API_URL, endpointId: 'p1' }), expect.anything(), expect.anything())
    expect(cloud.setActiveCloudPrinter).toHaveBeenCalledWith(null)
    expect(localSession.instance).toMatchObject({ apiUrl: WT_API_URL, endpointId: 'p1', name: 'Boxwood' })
    expect(socket.adoptTransportSocket).toHaveBeenCalledOnce()
    expect(webTransportReopen()).toEqual(expect.any(Function))
    expect(t.close).not.toHaveBeenCalled()
  })

  it('KAN-15312: a WebTransport reopen preserves the window only for the same printer', async () => {
    init.appInit.mockResolvedValue(loaded())
    await activateWebTransportPrinter(boxwood, async () => transport() as never)
    const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
    try {
      expect(await webTransportReopen()?.()).toBe(true)
      expect(init.appInit.mock.calls.at(-1)![2].keepSetup).toBe(true)
      await activateWebTransportPrinter({ printerId: 'p2', label: 'Elm' }, async () => transport('p2') as never)
      expect(init.appInit.mock.calls.at(-1)![2].keepSetup).toBeFalsy()
    } finally {
      close()
    }
  })

  it('releases everything and says so when the printer does not load', async () => {
    const t = transport()
    init.appInit.mockResolvedValue(loaded(false))
    expect(await activateWebTransportPrinter(boxwood, async () => t as any)).toBe(false)
    expect(t.close).toHaveBeenCalled()
    expect(binding.release).toHaveBeenCalled()
    expect(localSession.instance).toBeNull()
    expect(socket.adoptTransportSocket).not.toHaveBeenCalled()
    expect(activationState.error).toMatch(/Could not connect to Boxwood/)
    expect(webTransportReopen()).toBeNull()
  })

  it('releases when the session cannot be set up, with the reason, and opens nothing', async () => {
    expect(await activateWebTransportPrinter(boxwood, async () => { throw new Error('wt: handshake') })).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(binding.bind).not.toHaveBeenCalled()
    expect(activationState.error).toBe('wt: handshake')
    expect(localSession.instance).toBeNull()
  })

  it('releases when the socket cannot be opened', async () => {
    const t = transport()
    t.openWebSocket.mockRejectedValue(new Error('wt: closed'))
    init.appInit.mockResolvedValue(loaded())
    expect(await activateWebTransportPrinter(boxwood, async () => t as any)).toBe(false)
    expect(t.close).toHaveBeenCalled()
    expect(binding.release).toHaveBeenCalled()
    expect(localSession.instance).toBeNull()
    expect(webTransportReopen()).toBeNull()
  })

  it('a session that comes up after another printer was opened is closed, never bound', async () => {
    const slow = later<ReturnType<typeof transport>>()
    const late = transport()
    const first = activateWebTransportPrinter(boxwood, () => slow.promise as any)
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.1.5', socketUrl: 'x' }, apiConnected: true, apiAuthenticated: true })
    await activateLocalPrinter({ name: 'Walnut', apiUrl: 'http://192.168.1.5', socketUrl: 'ws://192.168.1.5/websocket', active: true })
    slow.resolve(late)
    expect(await first).toBe(false)
    expect(late.close).toHaveBeenCalled()
    expect(binding.bind).not.toHaveBeenCalled()
    expect(socket.adoptTransportSocket).not.toHaveBeenCalled()
  })

  it('an open replaced while the printer loads closes its session and adopts no socket', async () => {
    const load = later<ReturnType<typeof loaded>>()
    const t = transport()
    init.appInit.mockReturnValueOnce(load.promise)
    const first = activateWebTransportPrinter(boxwood, async () => t as any)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledTimes(1))
    const second = transport('p2')
    init.appInit.mockResolvedValue(loaded())
    const next = activateWebTransportPrinter({ printerId: 'p2', label: 'Walnut' }, async () => second as any)
    load.resolve(loaded())
    expect(await first).toBe(false)
    expect(t.close).toHaveBeenCalled()
    expect(await next).toBe(true)
    expect(second.close).not.toHaveBeenCalled()
    expect(localSession.instance).toMatchObject({ endpointId: 'p2' })
    expect(socket.adoptTransportSocket).toHaveBeenCalledTimes(1)
  })

  it('reopen opens the same printer again, and is gone once another printer is opened', async () => {
    init.appInit.mockResolvedValue(loaded())
    const connect = vi.fn(async () => transport() as any)
    await activateWebTransportPrinter(boxwood, connect)
    const reopen = webTransportReopen()!
    expect(await reopen()).toBe(true)
    expect(connect).toHaveBeenCalledTimes(2)
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.1.5', socketUrl: 'x' }, apiConnected: true, apiAuthenticated: true })
    await activateLocalPrinter({ name: 'Walnut', apiUrl: 'http://192.168.1.5', socketUrl: 'ws://192.168.1.5/websocket', active: true })
    expect(webTransportReopen()).toBeNull()
  })
})

describe('which printer answered', () => {
  it('another printer behind the session never opens, and nothing is torn down', async () => {
    const other = transport('p9')
    expect(await activateWebTransportPrinter(boxwood, async () => other as any)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(binding.bind).not.toHaveBeenCalled()
    expect(socket.close).not.toHaveBeenCalled()
    expect(other.close).toHaveBeenCalled()
    expect(activationState.error).toContain('different printer')
  })

  it('one that will not say who it is does not open either', async () => {
    const silent = { ...transport(), fetch: vi.fn(async () => new Response('', { status: 404 })) }
    expect(await activateWebTransportPrinter(boxwood, async () => silent as any)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
  })
})

describe('an open that cannot finish', () => {
  it('gives up after 45 s, closing the session, so the next way can be tried', async () => {
    vi.useFakeTimers()
    init.appInit.mockReturnValue(new Promise(() => {}))
    const t = transport()
    const open = activateWebTransportPrinter(boxwood, async () => t as any)
    await vi.advanceTimersByTimeAsync(46_000)
    expect(await open).toBe(false)
    expect(t.close).toHaveBeenCalled()
    expect(localSession.instance).toBeNull()
    vi.useRealTimers()
  })

  it('a printer that wants Moonraker\'s own login is not opened: it cannot be signed in to over this session', async () => {
    init.appInit.mockResolvedValue({ ...loaded(), apiAuthenticated: false })
    const t = transport()
    expect(await activateWebTransportPrinter(boxwood, async () => t as any)).toBe(false)
    expect(t.openWebSocket).not.toHaveBeenCalled()
    expect(localSession.instance).toBeNull()
  })
})

describe('a bound open that fails', () => {
  it('leaves no placeholder address, and the printer the page could not start on is the stop\'s again', async () => {
    const before = { name: 'Elm', apiUrl: 'https://x.muonlan.net', socketUrl: 'x', active: true, endpointId: 'p1' }
    deferred.printer = before
    init.appInit.mockImplementation(async () => {
      (app.default.state.config as { apiUrl?: string }).apiUrl = WT_API_URL
      deferred.printer = null
      return loaded(false)
    })
    expect(await activateWebTransportPrinter(boxwood, async () => transport() as any)).toBe(false)
    expect((app.default.state.config as { apiUrl?: string }).apiUrl).toBe('')
    expect(deferred.printer).toBe(before)
    deferred.printer = null
  })

  it('that never got a session leaves the printer that is open alone', async () => {
    vi.useFakeTimers()
    const open = { name: 'Walnut', apiUrl: 'http://192.168.1.5', socketUrl: 'x', active: true }
    localSession.instance = open
    const opening = activateWebTransportPrinter(boxwood, () => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(46_000)
    expect(await opening).toBe(false)
    expect(localSession.instance).toBe(open)
    vi.useRealTimers()
  })

  it('something started while the session was set up: nothing is torn down', async () => {
    const t = transport()
    expect(await activateWebTransportPrinter({ ...boxwood, mayTakeOver: () => false }, async () => t as any)).toBe(false)
    expect(binding.bind).not.toHaveBeenCalled()
    expect(socket.releaseTransportSocket).not.toHaveBeenCalled()
    expect(socket.close).not.toHaveBeenCalled()
    expect(t.close).toHaveBeenCalled()
  })
})

describe('the session still open keeps the printer the stop is for', () => {
  const config = () => app.default.state.config as { apiUrl?: string }
  const openP1 = async (connect: () => Promise<unknown> = async () => transport() as any) => {
    init.appInit.mockImplementation(async () => { config().apiUrl = WT_API_URL; return loaded() })
    expect(await activateWebTransportPrinter(boxwood, connect as never)).toBe(true)
    // Opening let go of whatever the last test left open: only what happens from here on counts.
    binding.release.mockClear()
  }
  const stillP1 = () => {
    expect(localSession.instance).toMatchObject({ endpointId: 'p1', apiUrl: WT_API_URL })
    expect(config().apiUrl).toBe(WT_API_URL)
    expect(binding.release).not.toHaveBeenCalled()
  }

  it('while another printer is being opened over the cloud', async () => {
    await openP1()
    cloud.borrowCloudPrinter.mockReturnValue(new Promise(() => {}))
    activateCloudPrinter('p2').catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 20))
    stillP1()
  })

  it('when another printer\'s plain address does not answer', async () => {
    await openP1()
    vi.mocked(discovery.pageReach).mockResolvedValueOnce('silent')
    expect(await activateLocalPrinter({ name: 'Walnut', apiUrl: 'http://192.168.1.5', socketUrl: 'x', active: true })).toBe(false)
    stillP1()
  })

  it('when opening it again can not dial', async () => {
    let dials = 0
    await openP1(async () => { if (dials++) throw new Error('wt: unreachable'); return transport() })
    expect(await webTransportReopen()!()).toBe(false)
    stillP1()
  })
})

describe('another printer refused at once', () => {
  const refused = () => Promise.reject(new Error('printer is offline'))

  it('leaves the session over WebTransport open, and the stop goes to that printer', async () => {
    init.appInit.mockImplementation(async () => { app.default.state.config.apiUrl = WT_API_URL; return loaded() })
    expect(await activateWebTransportPrinter(boxwood, async () => transport() as any)).toBe(true)
    binding.release.mockClear()
    cloud.borrowCloudPrinter.mockImplementation(refused)
    await expect(activateCloudPrinter('p2')).rejects.toThrow('offline')
    expect(binding.release).not.toHaveBeenCalled()
    // What the stop reads: the live session, at the address that is open.
    expect(localSession.instance).toMatchObject({ endpointId: 'p1', apiUrl: WT_API_URL })
    expect(app.default.state.config.apiUrl).toBe(WT_API_URL)
    expect(webTransportReopen()).not.toBeNull()
  })

  it('leaves a session over the cloud open too', async () => {
    init.appInit.mockResolvedValue(loaded())
    cloud.borrowCloudPrinter.mockResolvedValueOnce(transport())
    await activateCloudPrinter('p1')
    binding.release.mockClear()
    cloud.setActiveCloudPrinter.mockClear()
    cloud.borrowCloudPrinter.mockImplementation(refused)
    await expect(activateCloudPrinter('p2')).rejects.toThrow('offline')
    expect(binding.release).not.toHaveBeenCalled()
    expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith(null)
  })

  it('still lets go of that same printer\'s own dead Muon3D session', async () => {
    init.appInit.mockResolvedValue(loaded())
    cloud.borrowCloudPrinter.mockResolvedValueOnce(transport())
    await activateCloudPrinter('p1')
    binding.release.mockClear()
    cloud.borrowCloudPrinter.mockImplementation(refused)
    await expect(activateCloudPrinter('p1')).rejects.toThrow('offline')
    expect(binding.release).toHaveBeenCalled()
  })
})
