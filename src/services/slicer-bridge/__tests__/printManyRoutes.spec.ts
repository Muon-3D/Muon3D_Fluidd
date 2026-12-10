/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { resolveRoute } from '@/services/print-many'
import type { HttpClient } from '../adapter'

const ID_A = 'a'.repeat(64)
const ID_B = 'b'.repeat(64)

const irohMocks = vi.hoisted(() => ({
  browserEndpoint: vi.fn(),
  endpointForDial: vi.fn()
}))

const bleMocks = vi.hoisted(() => ({
  bluetoothRouteFor: vi.fn(),
  openBleLink: vi.fn(),
  takesBleLinks: vi.fn(() => true),
  useBluetoothFor: vi.fn(),
  wantsBluetoothFor: vi.fn(() => false)
}))

const routeChoiceMocks = vi.hoisted(() => ({
  routeMode: vi.fn(() => 'auto' as 'auto' | 'lan' | 'cloud' | 'ble')
}))

const cloudStateMock = vi.hoisted(() => ({
  cloudState: {
    activePrinterId: null as string | null,
    config: { relay_url: 'https://relay.example.test' } as { relay_url?: string } | null
  },
  cloudPrinterConnection: vi.fn()
}))

const activationMock = vi.hoisted(() => ({
  activationState: { switching: null as string | null }
}))

const lanFetchMock = vi.hoisted(() => ({ lanFetch: vi.fn() }))

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch: lanFetchMock.lanFetch }))
vi.mock('@/services/muon-cloud/iroh', () => irohMocks)
vi.mock('@/services/muon-ble/link', () => bleMocks)
vi.mock('@/services/muon-cloud/route-choice', () => routeChoiceMocks)
vi.mock('@/services/muon-cloud/state', () => cloudStateMock)
vi.mock('@/services/muon-cloud/activate', () => activationMock)

const { createPrintManySendDeps } = await import('../printManyRoutes')

function makeEntry (overrides: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return {
    key: `cloud:${ID_A}`,
    section: 'cloud',
    name: 'Walnut',
    endpointId: ID_A,
    health: 'online',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    ...overrides
  }
}

function makeHttp (): HttpClient {
  return {
    get: vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {} as any,
      data: JSON.stringify({ result: {} })
    })),
    post: vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {} as any,
      data: JSON.stringify({ result: 'ok' })
    }))
  }
}

afterEach(() => {
  vi.clearAllMocks()
  cloudStateMock.cloudState.activePrinterId = null
  activationMock.activationState.switching = null
  routeChoiceMocks.routeMode.mockReturnValue('auto')
  bleMocks.wantsBluetoothFor.mockReturnValue(false)
  bleMocks.takesBleLinks.mockReturnValue(true)
})

describe('createPrintManySendDeps', () => {
  it('auto-fallback to Bluetooth uses browserEndpoint + openBleLink without calling useBluetoothFor or closing the shared endpoint', async () => {
    const closeEndpoint = vi.fn()
    const closePrinter = vi.fn()
    const disconnectLink = vi.fn(async () => {})
    const fakeDevice = { id: 'ble-dev-1' } as any
    const link = {
      printerId: ID_A,
      info: {} as any,
      disconnect: disconnectLink,
      closed: new Promise<void>(() => {}),
      isOpen: () => true,
      lastTrafficAt: () => Date.now()
    }
    const wasmPrinter = {
      fetch: vi.fn(async () => ({ status: 200, body: new TextEncoder().encode('{}') })),
      close: closePrinter
    }
    const endpoint = {
      addLink: vi.fn(),
      connect: vi.fn(async () => wasmPrinter),
      close: closeEndpoint
    }

    irohMocks.browserEndpoint.mockResolvedValue(endpoint)
    bleMocks.openBleLink.mockResolvedValue(link)

    const deps = createPrintManySendDeps({
      http: makeHttp(),
      remote: () => false,
      apiUrl: () => ''
    })

    const nearbyOnly = makeEntry({
      section: 'found',
      cloud: undefined,
      lan: undefined,
      health: 'nearby',
      nearby: {
        deviceId: 'ble-dev-1',
        endpointId: ID_A,
        device: fakeDevice,
        display: 'Walnut',
        localName: 'Walnut',
        advert: null,
        heardAt: Date.now()
      }
    })

    const route = await resolveRoute(nearbyOnly, deps.routeDeps!)
    expect(route.kind).toBe('bluetooth')
    expect(irohMocks.browserEndpoint).toHaveBeenCalledTimes(1)
    expect(irohMocks.endpointForDial).not.toHaveBeenCalled()
    expect(bleMocks.useBluetoothFor).not.toHaveBeenCalled()
    expect(bleMocks.bluetoothRouteFor).not.toHaveBeenCalled()
    expect(bleMocks.openBleLink).toHaveBeenCalledWith(endpoint, fakeDevice)
    expect(closeEndpoint).not.toHaveBeenCalled()

    deps.dispose()
    expect(closePrinter).toHaveBeenCalledTimes(1)
    expect(disconnectLink).toHaveBeenCalledTimes(1)
    expect(closeEndpoint).not.toHaveBeenCalled()
  })

  it('routes a selected BLE printer through selectedRoute rather than bluetoothRoute', async () => {
    cloudStateMock.cloudState.activePrinterId = ID_A
    routeChoiceMocks.routeMode.mockReturnValue('ble')
    bleMocks.wantsBluetoothFor.mockReturnValue(true)

    const http = makeHttp()
    const deps = createPrintManySendDeps({
      http,
      remote: () => true,
      apiUrl: () => 'https://muon-cloud.invalid'
    })

    const selectedBle = makeEntry({
      active: 'cloud',
      route: 'bluetooth',
      cloud: {
        id: ID_A,
        name: 'Walnut',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'operator'
      }
    })

    const route = await resolveRoute(selectedBle, deps.routeDeps!)
    expect(route.kind).toBe('selected')
    expect(irohMocks.browserEndpoint).not.toHaveBeenCalled()
    expect(bleMocks.bluetoothRouteFor).not.toHaveBeenCalled()

    await route.request('GET', '/printer/objects/query?print_stats=state,filename')
    expect(http.get).toHaveBeenCalledTimes(1)
  })

  it('guards explicit cloud mode when active cloud entry is actually on bluetooth', async () => {
    cloudStateMock.cloudState.activePrinterId = ID_A
    routeChoiceMocks.routeMode.mockReturnValue('cloud')

    const transport = {
      fetch: vi.fn(async () => new Response('{}', { status: 200 })),
      openWebSocket: vi.fn(),
      close: vi.fn()
    }
    cloudStateMock.cloudPrinterConnection.mockResolvedValue(transport)

    const deps = createPrintManySendDeps({
      http: makeHttp(),
      remote: () => true
    })

    const entry = makeEntry({
      active: 'cloud',
      route: 'bluetooth',
      cloud: {
        id: ID_A,
        name: 'Walnut',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'operator'
      }
    })

    const route = await resolveRoute(entry, deps.routeDeps!)
    expect(route.kind).toBe('cloud')
    expect(cloudStateMock.cloudPrinterConnection).toHaveBeenCalledWith(ID_A)
  })

  it('does not treat another printer saved at the open address as the open one (KAN-9809)', () => {
    const at = 'http://192.168.137.5'
    const deps = createPrintManySendDeps({
      http: makeHttp(),
      remote: () => false,
      apiUrl: () => at,
      endpointId: () => ID_A.toUpperCase()
    })
    const saved = [{ name: 'x', apiUrl: at, socketUrl: 'ws://192.168.137.5/websocket', active: false }]
    const open = makeEntry({ key: 'local:a', endpointId: ID_A, saved })
    const other = makeEntry({ key: 'local:b', endpointId: ID_B, saved })
    expect(deps.routeDeps!.isSelected!(open)).toBe(true)
    expect(deps.routeDeps!.isSelected!(other)).toBe(false)
    // Without the open printer's id (an old entry) the address decides, as before.
    const old = createPrintManySendDeps({ http: makeHttp(), remote: () => false, apiUrl: () => at })
    expect(old.routeDeps!.isSelected!(other)).toBe(true)
  })

  describe('the LAN route asks who answers before a file goes there (KAN-9809)', () => {
    const at = 'http://192.168.137.5'
    const smew = () => makeEntry({
      key: 'local:smew',
      endpointId: ID_B,
      saved: [{ name: 'Smew', apiUrl: at, socketUrl: 'ws://192.168.137.5/websocket', active: false }]
    })
    const identity = (endpointId: string) => ({ ok: true, status: 200, json: async () => ({ result: { endpoint_id: endpointId } }) })
    const deps = () => {
      routeChoiceMocks.routeMode.mockReturnValue('lan')
      return createPrintManySendDeps({ http: makeHttp(), remote: () => false, apiUrl: () => 'http://192.168.137.99' })
    }

    it('refuses to send to Smew when Newt answers at its saved address', async () => {
      lanFetchMock.lanFetch.mockResolvedValue(identity(ID_A))
      await expect(resolveRoute(smew(), deps().routeDeps!)).rejects.toMatchObject({ name: 'RouteError', kind: 'offline' })
    })

    it('sends when the printer that answers is the one picked', async () => {
      lanFetchMock.lanFetch.mockResolvedValue(identity(ID_B))
      await expect(resolveRoute(smew(), deps().routeDeps!)).resolves.toMatchObject({ kind: 'lan' })
    })

    it('sends as before when the printer gives no identity (an older image) or the read fails', async () => {
      lanFetchMock.lanFetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) })
      await expect(resolveRoute(smew(), deps().routeDeps!)).resolves.toMatchObject({ kind: 'lan' })
      lanFetchMock.lanFetch.mockRejectedValue(new Error('network'))
      await expect(resolveRoute(smew(), deps().routeDeps!)).resolves.toMatchObject({ kind: 'lan' })
    })
  })

  it('selectedRoute refuses with RouteError(offline) when Fluidd selection changes before a request', async () => {
    let currentApi = 'http://192.168.1.10'
    let remote = false
    const http = makeHttp()
    const deps = createPrintManySendDeps({
      http,
      remote: () => remote,
      apiUrl: () => currentApi
    })

    const localEntry = makeEntry({
      key: 'local:http://192.168.1.10',
      section: 'local',
      endpointId: null,
      active: 'local',
      saved: [
        { name: 'Boxwood', apiUrl: 'http://192.168.1.10', socketUrl: 'ws://192.168.1.10/websocket', active: true }
      ]
    })

    const route = await resolveRoute(localEntry, deps.routeDeps!)
    expect(route.kind).toBe('selected')
    await expect(route.request('GET', '/printer/objects/query?print_stats=state,filename')).resolves.toMatchObject({ status: 200 })
    expect(http.get).toHaveBeenCalledTimes(1)

    // Switch local selection to another printer: subsequent calls on the resolved route must refuse.
    currentApi = 'http://192.168.1.99'
    await expect(route.request('POST', '/printer/print/start', { bytes: '{}', contentType: 'application/json' }))
      .rejects.toMatchObject({ name: 'RouteError', kind: 'offline' })
    expect(http.post).not.toHaveBeenCalled()

    // Switch to a cloud printer: also refuses.
    currentApi = 'http://192.168.1.10'
    remote = true
    cloudStateMock.cloudState.activePrinterId = ID_B
    await expect(route.request('GET', '/printer/objects/query?print_stats=state,filename'))
      .rejects.toMatchObject({ name: 'RouteError', kind: 'offline' })
    expect(http.get).toHaveBeenCalledTimes(1)
  })

  it('uses cloudRoute rather than selectedRoute when cloudState.activePrinterId is stale while remote() is false', async () => {
    cloudStateMock.cloudState.activePrinterId = ID_A
    const transport = {
      fetch: vi.fn(async () => new Response('{}', { status: 200 })),
      openWebSocket: vi.fn(),
      close: vi.fn()
    }
    cloudStateMock.cloudPrinterConnection.mockResolvedValue(transport)

    const http = makeHttp()
    const deps = createPrintManySendDeps({
      http,
      remote: () => false,
      apiUrl: () => 'http://192.168.1.10'
    })

    const cloudEntry = makeEntry({
      active: null,
      cloud: {
        id: ID_A,
        name: 'Walnut',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'operator'
      }
    })

    const route = await resolveRoute(cloudEntry, deps.routeDeps!)
    expect(route.kind).toBe('cloud')
    expect(cloudStateMock.cloudPrinterConnection).toHaveBeenCalledWith(ID_A)
    expect(http.get).not.toHaveBeenCalled()
    expect(http.post).not.toHaveBeenCalled()
  })
})
