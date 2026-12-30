import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudState } from '@/services/muon-cloud/state'

const nearby = vi.hoisted(() => ({
  nearbyState: { printers: [], support: 'supported', radio: 'on' },
  lookNearby: vi.fn(),
  permittedPrinterFor: vi.fn(),
  rememberedName: vi.fn(),
  isPrinter: vi.fn()
}))
vi.mock('@/services/muon-ble/nearby', () => nearby)
const { default: PrinterEntriesMixin } = await import('../printer-entries')
const connect = (PrinterEntriesMixin as unknown as { options: { methods: { onConnectOverBluetooth: (this: unknown) => Promise<void> } } }).options.methods.onConnectOverBluetooth
const heard = { deviceId: 'dev-a', endpointId: 'printer-a', display: 'Boxwood', device: {} }
const component = () => ({
  directory: { cloud: [] as unknown[], local: [] as unknown[], found: [] as unknown[] },
  notice: 'old' as string | null,
  connectOverBluetooth: vi.fn(),
  pairNearbyPrinter: vi.fn(),
  openFoundEntry: vi.fn()
})

beforeEach(() => {
  vi.clearAllMocks()
  nearby.lookNearby.mockResolvedValue(heard)
  cloudState.ready = true
})

describe('the primary Bluetooth action', () => {
  it('holds Bluetooth for a saved printer, rather than telling the person to open its tile', async () => {
    const c = component()
    c.directory.local = [{ key: 'saved:a', nearby: heard }]
    await connect.call(c)
    expect(c.pairNearbyPrinter).toHaveBeenCalledWith(heard, 'saved:a', true)
    expect(c.notice).toBeNull()
    expect(c.openFoundEntry).not.toHaveBeenCalled()
  })

  it('holds Bluetooth for a LAN-discovered printer instead of taking its automatic LAN route', async () => {
    const c = component()
    c.directory.found = [{ key: 'found:a', nearby: heard, row: { action: 'open' } }]
    await connect.call(c)
    expect(c.pairNearbyPrinter).toHaveBeenCalledWith(heard, 'found:a', true)
    expect(c.openFoundEntry).not.toHaveBeenCalled()
  })

  // On 24 Dec 2026: the first try met another device's connection, the row became one this browser knows, and choosing the
  // printer again did nothing, with no word.
  it.each(['open-bluetooth', 'nearby-info', 'open-cloud'])('KAN-13413: a printer chosen in the list opens, whatever kind its row is by then: %s', async action => {
    const c = component()
    c.directory.found = [{ key: 'found:a', nearby: heard, row: { action } }]
    await connect.call(c)
    expect(c.pairNearbyPrinter).toHaveBeenCalledWith(heard, 'found:a', true)
  })

  it('still opens account printers using their chosen Bluetooth device', async () => {
    const c = component()
    nearby.isPrinter.mockReturnValueOnce(true)
    const entry = { cloud: { id: heard.endpointId } }
    c.directory.cloud = [entry]
    await connect.call(c)
    expect(c.connectOverBluetooth).toHaveBeenCalledWith(entry, heard)
    expect(c.pairNearbyPrinter).not.toHaveBeenCalled()
  })

  it('keeps setup for a printer that has not been set up', async () => {
    const c = component()
    const entry = { key: 'found:a', nearby: heard, row: { action: 'set-up' } }
    c.directory.found = [entry]
    await connect.call(c)
    expect(c.openFoundEntry).toHaveBeenCalledWith(entry, true)
    expect(c.pairNearbyPrinter).not.toHaveBeenCalled()
  })

  it('does nothing when the chooser is dismissed', async () => {
    const c = component()
    nearby.lookNearby.mockResolvedValueOnce(null)
    await connect.call(c)
    expect(c.pairNearbyPrinter).not.toHaveBeenCalled()
    expect(c.openFoundEntry).not.toHaveBeenCalled()
    expect(c.notice).toBeNull()
  })

  it('says why an unidentified device cannot be opened', async () => {
    const c = component()
    nearby.lookNearby.mockResolvedValueOnce({ ...heard, endpointId: null })
    await connect.call(c)
    expect(c.pairNearbyPrinter).not.toHaveBeenCalled()
    expect(c.notice).toContain("Couldn't tell which printer")
  })
})

describe('a found printer that is not set up', () => {
  const open = (PrinterEntriesMixin as unknown as { options: { methods: { openFoundEntry: (this: unknown, e: unknown) => void } } }).options.methods.openFoundEntry

  it('notes where it answered and by which full id, then opens its set-up page', async () => {
    const { isNewPrinter, printerIsReady, setupPage } = await import('@/services/muon-setup/waiting')
    const push = vi.fn(async () => {})
    const id = 'ab'.repeat(32)
    open.call({ $router: { push } }, { key: 'found:a', row: { action: 'set-up', lan: { suffix: 'A1b2', setup: 'new', apiUrl: 'http://printer.invalid', endpointId: id } } })
    expect(push.mock.calls).toEqual([[{ path: '/printers/new/a1b2', query: { p: id } }]])
    expect(setupPage()).toBe('/printers/new/a1b2')
    expect(isNewPrinter('http://printer.invalid', id)).toBe(true)
    printerIsReady('http://printer.invalid', id)
  })

  it('opens the finder by its full id, with no address made from the four characters it says', () => {
    const push = vi.fn(async () => {})
    const id = 'ab'.repeat(32)
    open.call({ $router: { push } }, { key: 'found:a', row: { action: 'set-up', lan: { suffix: '../x', setup: 'new', apiUrl: 'http://printer.invalid', endpointId: id } } })
    expect(push.mock.calls).toEqual([[{ path: '/setup/find', query: { p: id } }]])
  })
})

describe('the line about a failed open', () => {
  it('is not drawn while it is the one not to be shown', async () => {
    const { activationState } = await import('@/services/muon-cloud/activate')
    const drawn = () => (PrinterEntriesMixin as unknown as { options: { computed: { activationError: { get: () => string | null } } } })
      .options.computed.activationError.get.call({ routeProblem: null })
    Object.assign(activationState, { choose: null, error: 'Could not connect to Walnut.', quietError: 'Could not connect to Walnut.' })
    expect(drawn()).toBeNull()
    activationState.error = 'Another line.'
    expect(drawn()).toBe('Another line.')
    // The same words written again, as for a printer that is set up, are a new line and are drawn.
    Object.assign(activationState, { error: 'Could not connect to Walnut.', quietError: 'Could not connect to Walnut.' })
    activationState.error = 'Could not connect to Walnut.'
    expect(drawn()).toBe('Could not connect to Walnut.')
    Object.assign(activationState, { error: null, quietError: null })
  })
})
