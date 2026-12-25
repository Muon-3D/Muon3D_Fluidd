/**
 * KAN-13413: "Connect over Bluetooth" on a printer's own page. What a person saw on 24 Dec 2026: no way but the
 * unencrypted one in a home whose router hides the secure name, and after a reload a "Try again" that never opened the
 * browser's list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const look = vi.hoisted(() => vi.fn())
const nearby = vi.hoisted(() => ({ nearbyState: { error: null as string | null } }))
vi.mock('@/services/muon-ble/nearby', () => ({
  lookNearby: look,
  nearbyState: nearby.nearbyState,
  isPrinter: (p: { endpointId: string }, id: string) => p.endpointId === id
}))
const link = vi.hoisted(() => ({ reconnectBluetooth: vi.fn(), releaseBluetoothLink: vi.fn(async () => {}), stopUsingBluetoothFor: vi.fn(), useBluetoothFor: vi.fn() }))
vi.mock('@/services/muon-ble/link', () => link)
vi.mock('@/services/muon-ble/retry', () => ({ retryBluetooth: vi.fn() }))
const pairing = vi.hoisted(() => ({ startPairing: vi.fn(async () => {}) }))
vi.mock('@/services/muon-ble/pairing', () => pairing)
const cloud = vi.hoisted(() => ({ cloudState: { printers: [] as Array<{ id: string }>, activePrinterId: null as string | null }, dropCloudConnection: vi.fn(), rememberBluetoothOnly: vi.fn() }))
vi.mock('../state', () => cloud)
const activate = vi.hoisted(() => ({ activateCloudPrinter: vi.fn(), activationState: { error: null as string | null, pairing: null as string | null, switching: null as string | null } }))
vi.mock('../activate', () => activate)
const work = vi.hoisted(() => ({ switchBusy: vi.fn(() => false) }))
vi.mock('../switch-busy', () => work)
const stop = vi.hoisted(() => ({ stopRunning: vi.fn(() => false) }))
vi.mock('@/services/control/stop-running', async original => ({ ...await original<object>(), ...stop }))
vi.mock('@/store', () => ({ default: { state: { config: { apiUrl: '' }, socket: { open: false } } } }))

const { bluetoothWay, connectByBluetooth, mayBeKnown } = await import('../bluetooth-way')
const { routeMode, chooseRouteMode } = await import('../route-choice')
const { noteOpenStarted } = await import('@/services/printer-pages/generation')

const ID = 'c1'.repeat(32)
const WELLIE = { id: ID, name: 'Wellie · c120' }
const heard = (over: object = {}) => ({ endpointId: ID, localName: 'muon-m1-wellie-c120', display: 'Wellie · c120', device: { id: 'dev' }, ...over })

beforeEach(() => {
  look.mockReset().mockResolvedValue(heard())
  activate.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  Object.assign(activate.activationState, { error: null, pairing: null })
  nearby.nearbyState.error = null
  work.switchBusy.mockReset().mockReturnValue(false)
  stop.stopRunning.mockReset().mockReturnValue(false)
  cloud.cloudState.activePrinterId = null
  chooseRouteMode(ID, 'auto')
})
afterEach(() => { vi.clearAllMocks() })

describe('KAN-13413: one press on Connect over Bluetooth', () => {
  it("opens the browser's list in the press itself, with nothing waited for before it", () => {
    connectByBluetooth(WELLIE).catch(() => {})
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('opens the printer chosen, and holds Bluetooth as the way', async () => {
    expect(await connectByBluetooth(WELLIE)).toBe('opened')
    expect(link.useBluetoothFor).toHaveBeenCalledWith(ID, { id: 'dev' })
    expect(activate.activateCloudPrinter).toHaveBeenCalledWith(ID, { answerFirst: true, mayTakeOver: expect.any(Function) })
    expect(routeMode(ID)).toBe('ble')
    expect(bluetoothWay).toMatchObject({ phase: null, said: null })
  })

  it('another printer chosen: it is named, and nothing of it is opened in place of this one', async () => {
    look.mockResolvedValue(heard({ endpointId: 'aa'.repeat(32), localName: 'muon-m1-maple-e5ca', display: 'Maple · e5ca' }))
    expect(await connectByBluetooth(WELLIE)).toBe('another')
    expect(bluetoothWay.said).toBe('You chose Maple, and this page is for Wellie. Nothing was opened. Choose Wellie in the list.')
    expect(activate.activateCloudPrinter).not.toHaveBeenCalled()
    expect(link.useBluetoothFor).not.toHaveBeenCalled()
  })

  it('the list closed: nothing is said, and nothing changes', async () => {
    look.mockResolvedValue(null)
    expect(await connectByBluetooth(WELLIE)).toBe('dismissed')
    expect(bluetoothWay).toMatchObject({ phase: null, said: null })
  })

  it('a printer that could not be read: said here, not at the foot of the list', async () => {
    look.mockImplementation(async () => { nearby.nearbyState.error = "Wellie's Bluetooth connection dropped."; return null })
    expect(await connectByBluetooth(WELLIE)).toBe('failed')
    expect(bluetoothWay.said).toBe("Wellie's Bluetooth connection dropped.")
    expect(nearby.nearbyState.error).toBeNull()
  })

  it('one that does not open: why, and Bluetooth is not held, so every way stays open', async () => {
    activate.activateCloudPrinter.mockImplementation(async () => {
      activate.activationState.error = 'The Bluetooth connection to Wellie dropped. Another device may be connected to it, and only one can be at a time. Check that, then try again.'
      throw new Error('x')
    })
    expect(await connectByBluetooth(WELLIE)).toBe('failed')
    expect(bluetoothWay.said).toContain('Another device may be connected to it')
    expect(link.stopUsingBluetoothFor).toHaveBeenCalledWith(ID)
    expect(routeMode(ID)).toBe('auto')
  })

  it('one that wants its code goes on to pairing', async () => {
    activate.activateCloudPrinter.mockImplementation(async () => { activate.activationState.pairing = ID; throw new Error('x') })
    expect(await connectByBluetooth(WELLIE)).toBe('pairing')
    expect(pairing.startPairing).toHaveBeenCalledWith(ID)
    expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
  })

  it('something else opened while the list stood open: this press opens nothing over it', async () => {
    look.mockImplementation(async () => { await Promise.resolve(); noteOpenStarted(); return heard() })
    expect(await connectByBluetooth(WELLIE)).toBe('stale')
    expect(activate.activateCloudPrinter).not.toHaveBeenCalled()
  })

  describe('the printer that is open stays open until this one may take its place', () => {
    /** As activate.ts does it: the printer has answered, and the open one is let go of only when that is allowed. */
    const answered = (before: () => void = () => {}) => activate.activateCloudPrinter.mockImplementation(async (_id: string, o: { mayTakeOver: () => boolean }) => {
      before()
      if (!o.mayTakeOver()) throw new Error('superseded')
    })

    it('the page was left while the radio was at it: nothing is taken over, and Bluetooth is let go of', async () => {
      let here = true
      answered(() => { here = false })
      expect(await connectByBluetooth(WELLIE, () => here)).toBe('stale')
      expect(activate.activateCloudPrinter).toHaveBeenCalledTimes(1)
      expect(link.stopUsingBluetoothFor).toHaveBeenCalledWith(ID)
      expect(routeMode(ID)).toBe('auto')
      expect(bluetoothWay).toMatchObject({ phase: null, said: null })
    })

    it('the page was left while the list stood open: nothing is opened', async () => {
      expect(await connectByBluetooth(WELLIE, () => false)).toBe('stale')
      expect(activate.activateCloudPrinter).not.toHaveBeenCalled()
    })

    it('another printer was opened meanwhile: that one stays', async () => {
      answered(() => { noteOpenStarted() })
      expect(await connectByBluetooth(WELLIE)).toBe('stale')
      expect(activate.activateCloudPrinter).toHaveBeenCalledTimes(1)
    })

    it('something is on its way to the open printer: it waits for that, then opens', async () => {
      vi.useFakeTimers()
      try {
        work.switchBusy.mockReturnValue(true)
        answered()
        const opened = connectByBluetooth(WELLIE)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(activate.activateCloudPrinter).toHaveBeenCalledTimes(1)
        expect(bluetoothWay.phase).toBe('connecting')
        expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
        work.switchBusy.mockReturnValue(false)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(await opened).toBe('opened')
        expect(activate.activateCloudPrinter).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    describe('an emergency stop is on its way, perhaps over this very link', () => {
      beforeEach(() => { vi.useFakeTimers() })
      afterEach(() => { vi.useRealTimers() })

      const stopping = (now: boolean) => { stop.stopRunning.mockReturnValue(now) }

      it('the page was left: the link stays until the stop has ended', async () => {
        let here = true
        answered(() => { here = false; stopping(true) })
        expect(await connectByBluetooth(WELLIE, () => here)).toBe('stale')
        await vi.advanceTimersByTimeAsync(5_000)
        expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
        stopping(false)
        await vi.advanceTimersByTimeAsync(500)
        expect(link.stopUsingBluetoothFor).toHaveBeenCalledTimes(1)
      })

      it('it did not open: that is said at once, and the link stays until the stop has ended', async () => {
        activate.activateCloudPrinter.mockImplementation(async () => { stopping(true); throw new Error('Not opened') })
        expect(await connectByBluetooth(WELLIE)).toBe('failed')
        expect(bluetoothWay.said).toBe('Not opened')
        await vi.advanceTimersByTimeAsync(3_000)
        expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
        stopping(false)
        await vi.advanceTimersByTimeAsync(500)
        expect(link.stopUsingBluetoothFor).toHaveBeenCalledTimes(1)
      })

      it('pressed again meanwhile, and opened: the earlier press lets go of nothing', async () => {
        activate.activateCloudPrinter.mockImplementationOnce(async () => { stopping(true); throw new Error('Not opened') })
        expect(await connectByBluetooth(WELLIE)).toBe('failed')
        const again = connectByBluetooth(WELLIE)
        await vi.advanceTimersByTimeAsync(1_000)
        stopping(false)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(await again).toBe('opened')
        expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
      })

      it('pressed before the printer was chosen: nothing of its connections is taken down until the stop has ended', async () => {
        stopping(true)
        const opening = connectByBluetooth(WELLIE)
        await vi.advanceTimersByTimeAsync(5_000)
        for (const takesDown of [link.useBluetoothFor, link.releaseBluetoothLink, cloud.dropCloudConnection]) expect(takesDown).not.toHaveBeenCalled()
        stopping(false)
        await vi.advanceTimersByTimeAsync(500)
        expect(await opening).toBe('opened')
        expect(link.releaseBluetoothLink).toHaveBeenCalledTimes(1)
      })

      it('pressed while the old link was being hung up: the other connection stays until the stop has ended', async () => {
        link.releaseBluetoothLink.mockImplementationOnce(async () => { stopping(true) })
        const opening = connectByBluetooth(WELLIE)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(cloud.dropCloudConnection).not.toHaveBeenCalled()
        stopping(false)
        await vi.advanceTimersByTimeAsync(500)
        expect(await opening).toBe('opened')
        expect(cloud.dropCloudConnection).toHaveBeenCalledTimes(1)
      })

      it('the page left during the wait: nothing is taken down for it', async () => {
        let here = true
        stopping(true)
        const opening = connectByBluetooth(WELLIE, () => here)
        await vi.advanceTimersByTimeAsync(1_000)
        here = false
        await vi.advanceTimersByTimeAsync(500)
        expect(await opening).toBe('stale')
        stopping(false)
        await vi.advanceTimersByTimeAsync(1_000)
        // The link there was before this press is not this press's to let go of.
        for (const takesDown of [link.stopUsingBluetoothFor, link.releaseBluetoothLink, cloud.dropCloudConnection]) expect(takesDown).not.toHaveBeenCalled()
      })

      it('the same printer is the open one by then: its link stays', async () => {
        activate.activateCloudPrinter.mockImplementationOnce(async () => { stopping(true); throw new Error('Not opened') })
        expect(await connectByBluetooth(WELLIE)).toBe('failed')
        cloud.cloudState.activePrinterId = ID
        stopping(false)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(link.stopUsingBluetoothFor).not.toHaveBeenCalled()
      })
    })

    it('what is on its way does not end: it says so, and the open printer stays', async () => {
      vi.useFakeTimers()
      try {
        work.switchBusy.mockReturnValue(true)
        answered()
        const opened = connectByBluetooth(WELLIE)
        await vi.advanceTimersByTimeAsync(61_000)
        expect(await opened).toBe('failed')
        expect(activate.activateCloudPrinter).toHaveBeenCalledTimes(1)
        expect(bluetoothWay.said).toBe('Something is still being sent to the printer that is open. Connect to Wellie once that is done.')
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('a printer known by its name alone is told by its whole name, and one with only an address is not offered', async () => {
    expect(await connectByBluetooth({ id: null, name: 'wellie-c120' })).toBe('opened')
    expect(await connectByBluetooth({ id: null, name: 'wellie-0000' })).toBe('another')
    expect(mayBeKnown({ id: null, name: '192.168.1.20' })).toBe(false)
  })
})
