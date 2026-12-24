import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'
import { checkingRightsFor } from '@/services/muon-ble/granted-role'

// activate.ts pulls in the store, Fluidd's init and the Iroh transport at
// import. Each is replaced by something the test can hold back.
const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)
vi.mock('@/store', () => ({ default: { state: { config: { hostConfig: {} } } } }))
const cloud = vi.hoisted(() => ({
  borrowCloudPrinter: vi.fn(),
  dropCloudConnection: vi.fn(),
  setActiveCloudPrinter: vi.fn(),
  printerName: vi.fn(() => 'Boxwood · 367A'),
  cloudState: { activePrinterId: null, printers: [] as { id: string }[] }
}))
vi.mock('../state', () => cloud)
vi.mock('../discovery', () => ({ pageReach: vi.fn(async () => 'reached'), isOwnHotspot: vi.fn(() => false) }))
vi.mock('@/services/managed-session/httpTransportBinding', () => ({ bindHttpClientToPrinterTransport: vi.fn(() => () => {}) }))
const ble = vi.hoisted(() => ({
  reconnectBluetooth: vi.fn(),
  wantsBluetoothFor: vi.fn<[string], boolean>(() => false),
  bluetoothLinkUp: vi.fn<[string], boolean>(() => false),
  releaseBluetoothLink: vi.fn<[string], Promise<void>>(async () => {}),
  closeBackgroundBluetooth: vi.fn(async () => {}),
  leaveBluetoothRoute: vi.fn(),
  stopUsingBluetoothFor: vi.fn()
}))
vi.mock('@/services/muon-ble/link', () => ble)

const { localSession } = await import('../local-session')
const { cancelActivation, activateCloudPrinter, activateLocalPrinter, activationState, BLUETOOTH_OPEN_TIMEOUT_MS, LOAD_WAIT_MS, REMOTE_OPEN_TIMEOUT_MS, RemoteOpenTimeout, SwitchSuperseded } = await import('../activate')

const walnut: InstanceConfig = {
  name: 'Walnut · 8987',
  apiUrl: 'http://192.168.137.73',
  socketUrl: 'ws://192.168.137.73/websocket',
  active: true
}

const socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn(), adoptTransportSocket: vi.fn() }

function later<T> () {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(_resolve => { resolve = _resolve })
  return { promise, resolve }
}

function transport () {
  return { fetch: vi.fn(), openWebSocket: vi.fn(async () => ({ close: vi.fn() })), close: vi.fn() }
}

function loaded (apiUrl: string) {
  return { apiConfig: { apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket' }, apiConnected: true, apiAuthenticated: true }
}

beforeEach(() => {
  vi.clearAllMocks()
  ble.wantsBluetoothFor.mockReturnValue(false)
  ;(Vue as any).$socket = socket
  ;(Vue as any).$httpClient = {}
})

// KAN-12957: a printer over Bluetooth is asked what this person may do there for as long as it is the one being opened.
describe('asking a printer ends when the person leaves it', () => {
  /** Starting: it lets the page in and does not know its level. */
  const starting = () => ({ ...transport(), fetch: vi.fn(async (path: string) => new Response('{}', { status: path === '/server/info' ? 200 : 503 })) })

  beforeEach(() => {
    vi.useFakeTimers()
    ble.wantsBluetoothFor.mockImplementation(id => id === 'maple')
  })
  afterEach(() => { vi.useRealTimers() })

  const quiet = async (maple: ReturnType<typeof starting>) => {
    await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS + 100)
    const asked = maple.fetch.mock.calls.length
    expect(checkingRightsFor('maple')).toBe(false)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(maple.fetch.mock.calls.length).toBe(asked)
  }

  it('by Cancel, while it loads', async () => {
    const maple = starting()
    cloud.borrowCloudPrinter.mockResolvedValue(maple)
    init.appInit.mockReturnValue(new Promise(() => {}))
    const opening = activateCloudPrinter('maple').catch(e => e)
    await vi.advanceTimersByTimeAsync(3000)
    expect(checkingRightsFor('maple')).toBe(true)
    expect(maple.fetch.mock.calls.length).toBeGreaterThan(2)
    cancelActivation()
    expect(checkingRightsFor('maple')).toBe(false)
    await quiet(maple)
    await vi.advanceTimersByTimeAsync(BLUETOOTH_OPEN_TIMEOUT_MS)
    await opening
  })

  it.each([
    ['the link is up: it may be starting', true, /is connected over Bluetooth, but hasn't answered/],
    ['the link never came up: it is not called connected', false, /didn't open over Bluetooth/]
  ])('gives up after the time limit and says the truth when %s', async (_, up, words) => {
    ble.bluetoothLinkUp.mockReturnValue(up)
    cloud.borrowCloudPrinter.mockResolvedValue({ ...transport(), fetch: vi.fn(() => new Promise(() => {})) })
    const opening = activateCloudPrinter('maple').catch(e => e)
    await vi.advanceTimersByTimeAsync(BLUETOOTH_OPEN_TIMEOUT_MS + 100)
    expect((await opening).message).toMatch(words)
    ble.bluetoothLinkUp.mockReturnValue(false)
  })

  it('by opening another printer, while this one still waits its turn', async () => {
    const maple = starting()
    init.appInit.mockReturnValue(new Promise(() => {}))
    cloud.borrowCloudPrinter.mockResolvedValueOnce(transport()).mockResolvedValueOnce(maple).mockResolvedValue(transport())
    const first = activateCloudPrinter('walnut').catch(e => e)
    await vi.advanceTimersByTimeAsync(100)
    const second = activateCloudPrinter('maple').catch(e => e)
    await vi.advanceTimersByTimeAsync(2000)
    expect(checkingRightsFor('maple')).toBe(true)
    const third = activateCloudPrinter('boxwood').catch(e => e)
    await quiet(maple)
    expect(await second).toBeInstanceOf(SwitchSuperseded)
    await Promise.all([first, third])
  })
})

describe('switching printers', () => {
  it('closes the old socket and Bluetooth route, waiting for hangup before loading the next printer', async () => {
    const first = transport()
    cloud.borrowCloudPrinter.mockResolvedValue(first)
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))
    await activateCloudPrinter('boxwood')
    vi.clearAllMocks()
    ble.wantsBluetoothFor.mockImplementation(id => id === 'boxwood')
    const hangup = later<void>()
    ble.releaseBluetoothLink.mockReturnValueOnce(hangup.promise)
    const next = activateLocalPrinter(walnut)
    await vi.waitFor(() => expect(ble.releaseBluetoothLink).toHaveBeenCalledWith('boxwood'))
    expect(socket.releaseTransportSocket).toHaveBeenCalledWith(true)
    expect(first.close).toHaveBeenCalledOnce()
    expect(ble.stopUsingBluetoothFor).toHaveBeenCalledWith('boxwood')
    expect(init.appInit).not.toHaveBeenCalled()
    expect(socket.connect).not.toHaveBeenCalled()
    hangup.resolve()
    await expect(next).resolves.toBe(true)
    expect(init.appInit).toHaveBeenCalledOnce()
    expect(socket.connect).toHaveBeenCalledOnce()
  })

  it('moves the same printer to LAN without hanging up its Bluetooth link (KAN-10442)', async () => {
    cloud.borrowCloudPrinter.mockResolvedValue(transport())
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))
    await activateCloudPrinter('walnut')
    vi.clearAllMocks()
    ble.wantsBluetoothFor.mockReturnValue(true)
    await expect(activateLocalPrinter(walnut, 'walnut')).resolves.toBe(true)
    expect(ble.leaveBluetoothRoute).toHaveBeenCalledWith('walnut')
    expect(ble.closeBackgroundBluetooth).toHaveBeenCalledWith('walnut')
    expect(ble.releaseBluetoothLink).not.toHaveBeenCalled()
    expect(ble.stopUsingBluetoothFor).not.toHaveBeenCalled()
    expect(socket.releaseTransportSocket).toHaveBeenCalledWith(true)
  })

  it('does not disconnect a new Bluetooth link when reopening the same printer', async () => {
    cloud.borrowCloudPrinter.mockResolvedValue(transport())
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))
    await activateCloudPrinter('boxwood')
    ble.wantsBluetoothFor.mockReturnValue(true)
    await activateCloudPrinter('boxwood')
    expect(ble.releaseBluetoothLink).not.toHaveBeenCalled()
    expect(ble.stopUsingBluetoothFor).not.toHaveBeenCalled()
  })

  it('never loads two printers at once: the second waits for the first', async () => {
    // Two appInits at once reset each other's store; on 14 Oct the page
    // ended on Walnut's address after Boxwood was asked for.
    const walnutLoad = later<ReturnType<typeof loaded>>()
    init.appInit.mockReturnValueOnce(walnutLoad.promise)
    cloud.borrowCloudPrinter.mockResolvedValue(transport())
    init.appInit.mockResolvedValue(loaded('https://muon-cloud.invalid'))

    const toWalnut = activateLocalPrinter(walnut)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledTimes(1))
    const toBoxwood = activateCloudPrinter('boxwood')
    await vi.waitFor(() => expect(cloud.borrowCloudPrinter).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(init.appInit).toHaveBeenCalledTimes(1)
    expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith('boxwood')

    walnutLoad.resolve(loaded(walnut.apiUrl))
    await expect(toWalnut).resolves.toBe(false)
    await toBoxwood
    // Replaced while it loaded: Walnut's socket is never opened under Boxwood.
    expect(socket.connect).not.toHaveBeenCalled()
    expect(cloud.setActiveCloudPrinter).toHaveBeenLastCalledWith('boxwood')
    expect(socket.adoptTransportSocket).toHaveBeenCalledOnce()
  })

  it('tells the caller when a later switch replaced it, rather than resolving as if it worked', async () => {
    // A superseded switch used to resolve, and the Printers page then went
    // to "the printer Fluidd is on", which was another one.
    const borrowed = later<ReturnType<typeof transport>>()
    cloud.borrowCloudPrinter.mockReturnValueOnce(borrowed.promise)
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))

    const toBoxwood = activateCloudPrinter('boxwood')
    const toWalnut = activateLocalPrinter(walnut)
    const boxwood = transport()
    borrowed.resolve(boxwood)

    await expect(toBoxwood).rejects.toBeInstanceOf(SwitchSuperseded)
    await expect(toWalnut).resolves.toBe(true)
    expect(boxwood.close).toHaveBeenCalled()
    expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith('boxwood')
    expect(init.appInit).toHaveBeenCalledTimes(1)
    expect(init.appInit.mock.calls[0][0]).toBe(walnut)
    expect(socket.connect).toHaveBeenCalledWith(walnut.socketUrl)
  })

  it('does not load a switch that was replaced while it waited its turn', async () => {
    const walnutLoad = later<ReturnType<typeof loaded>>()
    init.appInit.mockReturnValueOnce(walnutLoad.promise)
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))
    cloud.borrowCloudPrinter.mockResolvedValue(transport())

    const first = activateLocalPrinter(walnut)
    await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledTimes(1))
    const toBoxwood = activateCloudPrinter('boxwood')
    const again = activateLocalPrinter(walnut)
    walnutLoad.resolve(loaded(walnut.apiUrl))

    await expect(first).resolves.toBe(false)
    await expect(toBoxwood).rejects.toBeInstanceOf(SwitchSuperseded)
    await expect(again).resolves.toBe(true)
    expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith('boxwood')
    expect(init.appInit.mock.calls.map(c => c[0])).toEqual([walnut, walnut])
  })

  it('lets the next printer open while a switch still waits for its grant', async () => {
    // Codex on #75: a grant retried for ever must not hold every later switch.
    cloud.borrowCloudPrinter.mockReturnValueOnce(new Promise(() => {}))
    init.appInit.mockResolvedValue(loaded(walnut.apiUrl))

    const stuck = activateCloudPrinter('boxwood')
    stuck.catch(() => {})
    await expect(activateLocalPrinter(walnut)).resolves.toBe(true)
  })

  it('waits for a load that stalls only so long', async () => {
    vi.useFakeTimers()
    try {
      init.appInit.mockReturnValueOnce(new Promise(() => {}))
      init.appInit.mockResolvedValue(loaded(walnut.apiUrl))

      activateLocalPrinter(walnut).catch(() => {})
      await vi.waitFor(() => expect(init.appInit).toHaveBeenCalledTimes(1))
      const next = activateLocalPrinter(walnut)
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await expect(next).resolves.toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('opening a printer over the cloud', () => {
  it('keeps the held Bluetooth choice and drop state when retrying the same printer fails', async () => {
    cloud.borrowCloudPrinter.mockResolvedValueOnce(transport())
    init.appInit.mockResolvedValue(loaded('https://muon-cloud.invalid'))
    await activateCloudPrinter('boxwood')
    ble.releaseBluetoothLink.mockClear()
    ble.stopUsingBluetoothFor.mockClear()

    cloud.borrowCloudPrinter.mockRejectedValueOnce(new Error('Bluetooth is still down'))
    await expect(activateCloudPrinter('boxwood')).rejects.toThrow('Bluetooth is still down')

    expect(ble.releaseBluetoothLink).not.toHaveBeenCalled()
    expect(ble.stopUsingBluetoothFor).not.toHaveBeenCalled()
    expect(activationState.error).toBe('Bluetooth is still down')
  })

  // Boxwood, 27 Oct: the grant reached the printer and its gateway connection
  // opened, but no request followed, and the page said "Opening" for good.
  it('gives up after a while, says why, and lets go of the printer, when the load never finishes', async () => {
    vi.useFakeTimers()
    try {
      const boxwood = transport()
      cloud.borrowCloudPrinter.mockResolvedValue(boxwood)
      const stalled = later<ReturnType<typeof loaded>>()
      init.appInit.mockReturnValueOnce(stalled.promise)

      const opening = activateCloudPrinter('boxwood')
      const settled = expect(opening).rejects.toBeInstanceOf(RemoteOpenTimeout)
      // At most LOAD_WAIT_MS behind any load still pending from before.
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      expect(init.appInit).toHaveBeenCalledOnce()
      expect(activationState.switching).toBe('boxwood')

      await vi.advanceTimersByTimeAsync(REMOTE_OPEN_TIMEOUT_MS - LOAD_WAIT_MS)
      await settled
      expect(activationState.error).toContain("Boxwood · 367A didn't open over the cloud")
      expect(activationState.switching).toBeNull()
      expect(boxwood.close).toHaveBeenCalled()
      expect(cloud.setActiveCloudPrinter).toHaveBeenLastCalledWith(null)
      // Trying again dials afresh rather than borrowing the stalled connection.
      expect(cloud.dropCloudConnection).toHaveBeenCalledWith('boxwood')

      // The load finishing late does not bring the abandoned printer back.
      cloud.setActiveCloudPrinter.mockClear()
      stalled.resolve(loaded('https://muon-cloud.invalid'))
      await vi.advanceTimersByTimeAsync(0)
      expect(socket.adoptTransportSocket).not.toHaveBeenCalled()
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up on a grant that never comes, and closes the printer if it comes later', async () => {
    vi.useFakeTimers()
    try {
      const borrowed = later<ReturnType<typeof transport>>()
      cloud.borrowCloudPrinter.mockReturnValueOnce(borrowed.promise)

      const opening = activateCloudPrinter('boxwood')
      const settled = expect(opening).rejects.toBeInstanceOf(RemoteOpenTimeout)
      await vi.advanceTimersByTimeAsync(REMOTE_OPEN_TIMEOUT_MS)
      await settled

      const boxwood = transport()
      borrowed.resolve(boxwood)
      await vi.waitFor(() => expect(boxwood.close).toHaveBeenCalled())
      expect(init.appInit).not.toHaveBeenCalled()
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith('boxwood')
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the printer Fluidd is on alone when the next one times out waiting for its grant', async () => {
    vi.useFakeTimers()
    try {
      const boxwood = transport()
      cloud.borrowCloudPrinter.mockResolvedValueOnce(boxwood)
      init.appInit.mockResolvedValue(loaded('https://muon-cloud.invalid'))
      const first = activateCloudPrinter('boxwood')
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await first
      cloud.setActiveCloudPrinter.mockClear()

      cloud.borrowCloudPrinter.mockReturnValueOnce(new Promise(() => {}))
      const second = activateCloudPrinter('walnut')
      const settled = expect(second).rejects.toBeInstanceOf(RemoteOpenTimeout)
      await vi.advanceTimersByTimeAsync(REMOTE_OPEN_TIMEOUT_MS)
      await settled

      expect(boxwood.close).not.toHaveBeenCalled()
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalled()
      expect(activationState.error).toContain("didn't open over the cloud")
    } finally {
      vi.useRealTimers()
    }
  })

  // KAN-13413: a printer's page asks for this, so that it can say why it is not open yet.
  describe('when it is to answer first', () => {
    const answerFirst = { answerFirst: true }
    beforeEach(() => {
      vi.useFakeTimers()
      init.appInit.mockResolvedValue(loaded('https://muon-cloud.invalid'))
    })
    afterEach(() => { vi.useRealTimers() })

    it('is not the open printer while the dial hangs, and the one that is open stays', async () => {
      const walnuts = transport()
      cloud.borrowCloudPrinter.mockResolvedValueOnce(walnuts)
      const first = activateCloudPrinter('walnut')
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await first
      cloud.setActiveCloudPrinter.mockClear()
      init.appInit.mockClear()

      const boxwood = { ...transport(), fetch: vi.fn(() => new Promise(() => {})) }
      cloud.borrowCloudPrinter.mockResolvedValueOnce(boxwood)
      const settled = expect(activateCloudPrinter('boxwood', answerFirst)).rejects.toBeInstanceOf(RemoteOpenTimeout)
      await vi.advanceTimersByTimeAsync(REMOTE_OPEN_TIMEOUT_MS - 1000)
      expect(boxwood.fetch).toHaveBeenCalledWith('/server/info')
      expect(activationState.switching).toBe('boxwood')
      await vi.advanceTimersByTimeAsync(1000)
      await settled
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalled()
      expect(init.appInit).not.toHaveBeenCalled()
      expect(walnuts.close).not.toHaveBeenCalled()
      expect(boxwood.close).toHaveBeenCalled()
      expect(cloud.dropCloudConnection).toHaveBeenCalledWith('boxwood')
    })

    it('opens by itself when the answer comes late', async () => {
      const answer = later<Response>()
      cloud.borrowCloudPrinter.mockResolvedValueOnce({ ...transport(), fetch: vi.fn(() => answer.promise) })
      const opening = activateCloudPrinter('boxwood', answerFirst)
      await vi.advanceTimersByTimeAsync(20_000)
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalled()
      answer.resolve(new Response('{}'))
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await opening
      expect(cloud.setActiveCloudPrinter).toHaveBeenLastCalledWith('boxwood')
    })

    it.each([
      ['the person went back to it', { mayTakeOver: () => false }, () => {}],
      ['the open was ended', {}, () => cancelActivation()]
    ])('leaves the open printer and its socket alone when the answer comes after %s', async (_what, may, before) => {
      const walnuts = transport()
      cloud.borrowCloudPrinter.mockResolvedValueOnce(walnuts)
      const first = activateCloudPrinter('walnut')
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await first
      vi.clearAllMocks()

      const answer = later<Response>()
      const boxwood = { ...transport(), fetch: vi.fn(() => answer.promise) }
      cloud.borrowCloudPrinter.mockResolvedValueOnce(boxwood)
      const settled = expect(activateCloudPrinter('boxwood', { ...answerFirst, ...may })).rejects.toBeInstanceOf(SwitchSuperseded)
      await vi.advanceTimersByTimeAsync(5000)
      before()
      answer.resolve(new Response('{}'))
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await settled
      expect(socket.releaseTransportSocket).not.toHaveBeenCalled()
      expect(walnuts.close).not.toHaveBeenCalled()
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalled()
      expect(init.appInit).not.toHaveBeenCalled()
      expect(boxwood.close).toHaveBeenCalled()
      expect(activationState.switching).toBeNull()
    })

    it('a local printer that is open keeps its session until the answer', async () => {
      localSession.instance = walnut
      const answer = later<Response>()
      cloud.borrowCloudPrinter.mockResolvedValueOnce({ ...transport(), fetch: vi.fn(() => answer.promise) })
      const opening = activateCloudPrinter('boxwood', answerFirst)
      await vi.advanceTimersByTimeAsync(5000)
      expect(localSession.instance).toEqual(walnut)
      answer.resolve(new Response('{}'))
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await opening
      expect(localSession.instance).toBeNull()
    })

    it('takes a refusal as an answer', async () => {
      cloud.borrowCloudPrinter.mockResolvedValueOnce({ ...transport(), fetch: vi.fn(async () => { throw Object.assign(new Error('only the owner is forwarded'), { status: 403 }) }) })
      const opening = activateCloudPrinter('boxwood', answerFirst)
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await opening
      expect(cloud.setActiveCloudPrinter).toHaveBeenLastCalledWith('boxwood')
    })

    it('asks once more after a dial that failed, and only once', async () => {
      const fetch = vi.fn(async () => { throw new Error('No path to the printer') })
      cloud.borrowCloudPrinter.mockResolvedValueOnce({ ...transport(), fetch })
      const settled = expect(activateCloudPrinter('boxwood', answerFirst)).rejects.toThrow('No path to the printer')
      await vi.advanceTimersByTimeAsync(0)
      await settled
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(cloud.setActiveCloudPrinter).not.toHaveBeenCalledWith('boxwood')
    })
  })

  it('does not time out a printer that opens in time', async () => {
    vi.useFakeTimers()
    try {
      cloud.borrowCloudPrinter.mockResolvedValue(transport())
      init.appInit.mockResolvedValue(loaded('https://muon-cloud.invalid'))

      const opening = activateCloudPrinter('boxwood')
      await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS)
      await opening
      await vi.advanceTimersByTimeAsync(REMOTE_OPEN_TIMEOUT_MS)
      expect(activationState.error).toBeNull()
      expect(cloud.setActiveCloudPrinter).toHaveBeenLastCalledWith('boxwood')
    } finally {
      vi.useRealTimers()
    }
  })
})
