import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'

// activate.ts pulls in the store, Fluidd's init and the Iroh transport at
// import. None of them is under test here.
const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)
const stop = vi.hoisted(() => ({ running: false }))
vi.mock('@/services/control/stop-running', async original => ({
  ...await original<object>(),
  stopRunning: () => stop.running
}))
vi.mock('@/store', () => ({ default: { state: { config: { hostConfig: {} } } } }))
vi.mock('../api', () => ({ cloudApi: {} }))
vi.mock('../centralLogin', () => ({ sessionUnknown: () => false }))
vi.mock('../iroh', () => ({ managedEndpointFactory: vi.fn() }))
vi.mock('../state', () => ({
  cloudState: { account: null },
  printerName: vi.fn(),
  requestAccess: vi.fn(),
  setActiveCloudPrinter: vi.fn()
}))
vi.mock('@/services/managed-transport', () => ({ createPrinterTransportForSelection: vi.fn() }))
vi.mock('@/services/managed-session/httpTransportBinding', () => ({ bindHttpClientToPrinterTransport: vi.fn() }))

const { activateLocalPrinter, activationState } = await import('../activate')
const { nearbyHost, pageCanReach, pageReach } = await import('../discovery')
const { localSession } = await import('../local-session')
const { beingOpened } = await import('@/services/connection/being-opened')
const { allowPlain, forgetPlainMemory } = await import('../plain-choice')
const { PrinterAccessRefused } = await import('@/services/managed-transport/refusal')

const printer: InstanceConfig = {
  name: 'Muon-boxwood-367a',
  apiUrl: 'http://192.168.1.153',
  socketUrl: 'ws://192.168.1.153/websocket',
  active: true
}

const socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn() }

/** The page's own origin: app.muon3d.com, or a printer's plain-HTTP page. */
function servedOver (protocol: 'https:' | 'http:') {
  vi.stubGlobal('location', { protocol, host: 'app.muon3d.com', hostname: 'app.muon3d.com' })
}

/** The browser's answer to the reachability check. */
function browserSays (outcome: 'answers' | 'blocks') {
  const fetch = vi.fn(async () => {
    if (outcome === 'blocks') throw new TypeError('Failed to fetch')
    return { ok: false, status: 0, type: 'opaque' } as Response
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** Chromium's local network permission for this page. */
function localNetwork (state: PermissionState) {
  vi.stubGlobal('navigator', {
    ...navigator,
    permissions: {
      query: vi.fn(async ({ name }: { name: string }) => {
        if (name !== 'local-network-access') throw new TypeError(`no permission ${name}`)
        return { state }
      })
    }
  })
}

function moonraker (apiConnected: boolean, apiAuthenticated = apiConnected, localRefusal = false) {
  init.appInit.mockResolvedValue({
    apiConfig: { apiUrl: printer.apiUrl, socketUrl: printer.socketUrl },
    apiConnected,
    apiAuthenticated,
    localRefusal
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  ;(Vue as any).$socket = socket
  activationState.error = null
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pageCanReach', () => {
  it('asks the printer with a local-network declaration from app.muon3d.com', async () => {
    servedOver('https:')
    const fetch = browserSays('answers')

    expect(await pageCanReach(printer.apiUrl)).toBe(true)
    expect(fetch).toHaveBeenCalledOnce()
    const [url, request] = fetch.mock.calls[0] as unknown as [string, RequestInit & { targetAddressSpace?: string }]
    expect(url).toBe('http://192.168.1.153/server/info')
    expect(request.mode).toBe('no-cors')
    expect(request.targetAddressSpace).toBe('local')
  })

  it('is false when the browser blocks the request as mixed content', async () => {
    servedOver('https:')
    browserSays('blocks')

    expect(await pageCanReach(printer.apiUrl)).toBe(false)
  })

  it('tells a block from an address nobody answers on', async () => {
    servedOver('https:')
    browserSays('blocks')
    expect(await pageReach(printer.apiUrl)).toBe('blocked')

    localNetwork('denied')
    expect(await pageReach(printer.apiUrl)).toBe('blocked')

    // Chrome let the request out, so nobody is at that address.
    localNetwork('granted')
    expect(await pageReach(printer.apiUrl)).toBe('silent')

    // A name may resolve to a public IPv6 address, which is still blocked.
    expect(await pageReach('http://muon-boxwood-367a.local')).toBe('blocked')
  })

  it('takes a request that waits out the time limit as unanswered, unless the prompt is still open', async () => {
    servedOver('https:')
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    expect(await pageReach(printer.apiUrl, 5)).toBe('silent')

    localNetwork('prompt')
    expect(await pageReach(printer.apiUrl, 5)).toBe('asking')
  })

  it('does not ask from a plain-HTTP page, where nothing is mixed content', async () => {
    servedOver('http:')
    const fetch = browserSays('blocks')

    expect(await pageCanReach(printer.apiUrl)).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('activateLocalPrinter, for a printer the person chose to open without encryption', () => {
  beforeEach(() => allowPlain('host 192.168.1.153'))

  it('leaves Fluidd where it was, and offers no printer address, when the browser blocks it', async () => {
    servedOver('https:')
    browserSays('blocks')
    moonraker(true)

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(socket.close).not.toHaveBeenCalled()
    expect(activationState.error).toContain('Muon-boxwood-367a')
  })

  it('closes nothing of the open printer while a stop is running, and opens once it is over', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(true)
    vi.useFakeTimers()
    stop.running = true
    try {
      const outcome = activateLocalPrinter(printer)
      await vi.advanceTimersByTimeAsync(3_000)
      expect(socket.close).not.toHaveBeenCalled()
      expect(socket.releaseTransportSocket).not.toHaveBeenCalled()
      expect(init.appInit).not.toHaveBeenCalled()
      stop.running = false
      await vi.advanceTimersByTimeAsync(250)
      await expect(outcome).resolves.toBe(true)
      expect(socket.close).toHaveBeenCalled()
    } finally {
      stop.running = false
      vi.useRealTimers()
    }
  })

  it('connects and reports success when the printer answers', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(true)

    expect(await activateLocalPrinter(printer)).toBe(true)
    expect(init.appInit).toHaveBeenCalledOnce()
    expect(socket.connect).toHaveBeenCalledWith(printer.socketUrl)
    expect(activationState.error).toBeNull()
  })

  it('KAN-15082: is being opened from the moment its printer is loaded until the socket has been told to connect', async () => {
    servedOver('https:')
    browserSays('answers')
    let load: (config: object) => void = () => {}
    init.appInit.mockReturnValueOnce(new Promise(resolve => { load = resolve }))
    const seen: number[] = []
    socket.connect.mockImplementationOnce(() => { seen.push(beingOpened.load) })
    expect(beingOpened.load).toBe(0)
    const opened = activateLocalPrinter(printer)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalled())
    expect(beingOpened.load).toBeGreaterThan(0)
    load({ apiConfig: printer, apiConnected: true, apiAuthenticated: true })
    expect(await opened).toBe(true)
    expect(seen).toEqual([expect.any(Number)])
    expect(seen[0]).toBeGreaterThan(0)
    expect(beingOpened.load).toBe(0)
  })

  it('KAN-15082: is no longer being opened once it did not answer, nor after a load that was replaced', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(false)
    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(beingOpened.load).toBe(0)
    let load: (config: object) => void = () => {}
    init.appInit.mockClear().mockReturnValueOnce(new Promise(resolve => { load = resolve }))
    const first = activateLocalPrinter(printer)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledOnce())
    let next: (config: object) => void = () => {}
    init.appInit.mockReturnValueOnce(new Promise(resolve => { next = resolve }))
    const second = activateLocalPrinter({ ...printer, name: 'Oak' })
    load({ apiConfig: printer, apiConnected: true, apiAuthenticated: true })
    expect(await first).toBe(false)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledTimes(2))
    expect(beingOpened.load).toBeGreaterThan(0)
    next({ apiConfig: printer, apiConnected: true, apiAuthenticated: true })
    expect(await second).toBe(true)
    expect(beingOpened.load).toBe(0)
  })

  it('reports success for a printer that wants a password, so its login page shows', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(true, false)

    expect(await activateLocalPrinter(printer)).toBe(true)
    expect(socket.connect).not.toHaveBeenCalled()
  })

  it('says the printer is not answering, and offers no page, when the browser let the request out', async () => {
    // The page Control used to offer here did not load either: nothing holds
    // the address.
    servedOver('https:')
    browserSays('blocks')
    localNetwork('granted')

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toContain("isn't answering at 192.168.1.153")
    expect(activationState.error).not.toContain('does not let')
  })

  it('asks the person to answer the browser\'s prompt while it is open', async () => {
    servedOver('https:')
    browserSays('blocks')
    localNetwork('prompt')

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toContain('when the browser asks')
  })

  it('offers no page for the printer\'s own hotspot address, which nobody on the home network reaches', async () => {
    servedOver('https:')
    browserSays('blocks')

    expect(await activateLocalPrinter({ ...printer, apiUrl: 'http://10.42.0.1' })).toBe(false)
    expect(activationState.error).toContain('own hotspot')
  })

  it('reports a failed open even if the printer was new', async () => {
    const { installSetupFirst, noteFoundNew, printerIsReady } = await import('@/services/muon-setup/waiting')
    servedOver('https:')
    browserSays('answers')
    moonraker(false)
    // The page it is pressed on: a failed open leaves it there.
    const router = { push: vi.fn(async () => {}), onReady: vi.fn(), afterEach: vi.fn(), currentRoute: { path: '/printers' } }
    installSetupFirst({ router: router as never, apiUrl: () => printer.apiUrl, suffixAt: async () => '367a' })
    noteFoundNew(printer.apiUrl, '367a')
    try {
      expect(await activateLocalPrinter(printer)).toBe(false)
      expect(activationState.error).toBe(`Could not connect to ${printer.name}.`)
      expect(router.push).not.toHaveBeenCalled()
      expect(router.currentRoute.path).toBe('/printers')
    } finally {
      printerIsReady(printer.apiUrl)
    }
  })

  describe('a failed open of a printer not set up', () => {
    const ID = 'ab'.repeat(32)
    const line = 'Could not connect to Muon-boxwood-367a.'
    const open = async (o: { id?: string, says?: string, unasked?: boolean, moved?: boolean }) => {
      const { noteFoundNew, printerIsReady } = await import('@/services/muon-setup/waiting')
      servedOver('http:')
      browserSays('answers')
      moonraker(false)
      noteFoundNew(printer.apiUrl, '367a', o.says ?? ID)
      try {
        expect(await activateLocalPrinter({ ...printer, endpointId: o.id }, null, undefined, undefined, !!o.unasked,
          o.moved ? Object.assign(new AbortController(), { taken: false }) : undefined)).toBe(false)
      } finally {
        printerIsReady(printer.apiUrl, o.says ?? ID)
      }
    }

    it.each([{ unasked: true }, { moved: true }])('that nobody asked for keeps its line for what asks again, not to be shown: %o', async how => {
      await open({ id: ID, ...how })
      expect(activationState.error).toBe(line)
      expect(activationState.mismatch).toBeFalsy()
      expect(activationState.quietError).toBe(line)
      // Any other line is shown.
      activationState.error = 'The emergency stop is still being sent. Try again once that is done.'
      expect(activationState.quietError).not.toBe(activationState.error)
    })

    it.each([
      ['pressed', { id: ID }],
      ['with no known id', { moved: true }],
      ['said of another id', { id: ID, says: 'cd'.repeat(32), moved: true }]
    ])('is shown: %s', async (_which, how) => {
      await open(how)
      expect(activationState.error).toBe(line)
      expect(activationState.quietError).toBeFalsy()
    })
  })

  it.each([
    [{ name: 'fluidd' }, 'the printer'],
    [{ name: 'fluidd', ownName: 'Walnut' }, 'Walnut']
  ])('never calls a printer by the apps\' own word: %o', async (names, said) => {
    servedOver('https:')
    browserSays('answers')
    moonraker(false)

    expect(await activateLocalPrinter({ ...printer, ...names })).toBe(false)
    expect(activationState.error).toBe(`Could not connect to ${said}.`)
  })

  it('reports failure, with no printer page to offer, when Moonraker never answers', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(false)

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toBe('Could not connect to Muon-boxwood-367a.')
  })

  it('throws a refusal for an anonymous 403 so the caller tries the account, and shows no "no access" itself', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(false, true, true)
    localSession.refused = null

    await expect(activateLocalPrinter(printer)).rejects.toBeInstanceOf(PrinterAccessRefused)
    expect(localSession.refused).toBeNull()
    expect(localSession.instance).toBeNull()
  })

  it('a network error is "could not connect", not a refusal', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(false, true, false)

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toBe('Could not connect to Muon-boxwood-367a.')
    expect(localSession.refused).toBeNull()
  })

  it('a move nobody pressed leaves the open printer when something has started on it meanwhile', async () => {
    servedOver('https:')
    browserSays('answers')
    moonraker(true)

    expect(await activateLocalPrinter(printer, null, () => false)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(socket.close).not.toHaveBeenCalled()
    expect(socket.connect).not.toHaveBeenCalled()
    expect(activationState.error).toBeNull()
  })
})

describe('the printer that is open, when another address cannot be reached', () => {
  const open: InstanceConfig = { name: 'Oak', apiUrl: 'http://192.168.1.9', socketUrl: 'ws://192.168.1.9/websocket', active: true, endpointId: 'oak' }

  type Move = [what: string, mayTakeOver: (() => boolean) | undefined, left: InstanceConfig | null]
  const moves: Move[] = [
    ['a move nobody pressed, with work under way: it stays, its id included', () => false, open],
    ['a move nobody pressed, with nothing under way: it stays too', () => true, open],
    ['a press: it is let go of', undefined, null]
  ]

  it.each(moves)('%s', async (_what, mayTakeOver, left) => {
    allowPlain('host 192.168.1.153')
    servedOver('https:')
    browserSays('blocks')
    localSession.instance = open

    expect(await activateLocalPrinter(printer, null, mayTakeOver)).toBe(false)
    expect(localSession.instance).toEqual(left)
    expect(socket.close).not.toHaveBeenCalled()
    localSession.instance = null
  })
})

describe('activateLocalPrinter with no choice made (KAN-13413)', () => {
  beforeEach(() => {
    forgetPlainMemory()
    sessionStorage.clear()
    servedOver('https:')
    moonraker(true)
  })

  const nothingOpened = () => {
    expect(init.appInit).not.toHaveBeenCalled()
    expect(socket.close).not.toHaveBeenCalled()
    expect(socket.connect).not.toHaveBeenCalled()
  }

  it('a browser that has the plain way: says that no secure connection was made, and asks the network nothing', async () => {
    vi.stubGlobal('Request', class { get targetAddressSpace () { return '' } })
    const fetch = browserSays('answers')

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toBe('Could not make a secure connection to Muon-boxwood-367a.')
    expect(fetch).not.toHaveBeenCalled()
    nothingOpened()
  })

  it('a browser that has none: the line that says so', async () => {
    browserSays('blocks')

    expect(await activateLocalPrinter(printer)).toBe(false)
    expect(activationState.error).toBe('This browser does not let app.muon3d.com reach Muon-boxwood-367a on your network.')
    nothingOpened()
  })
})

describe('nearbyHost', () => {
  it("skips the printer's own hotspot address, which sorts first", () => {
    expect(nearbyHost(['10.42.0.1', '192.168.1.153'])).toBe('192.168.1.153')
  })

  it('offers no address when the hotspot is the only one reported', () => {
    // Boxwood, 27 Oct: on the home Wi-Fi since 21:29, while the service still
    // gave 10.42.0.1 alone at 00:30, and Control offered http://10.42.0.1/.
    expect(nearbyHost(['10.42.0.1'])).toBeNull()
  })

  it('keeps other 10.x networks, which are ordinary home and office LANs', () => {
    expect(nearbyHost(['10.0.0.12'])).toBe('10.0.0.12')
  })

  it('has nothing to offer for a printer that reported no address', () => {
    expect(nearbyHost([])).toBeNull()
  })
})
