/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTransport } from '@/services/managed-transport/types'
import type { HttpClient } from '@/services/slicer-bridge/adapter'
import {
  createBluetoothRoute,
  createCloudRoute,
  createLanRoute,
  createSelectedRoute,
  resolveRoute,
  RouteError,
  type BleFetchSession,
  type PrintRoute,
  type PrintRouteKind
} from '../route'

const ID_A = 'a'.repeat(64)

function stubRoute (kind: PrintRouteKind, tag: string = kind): PrintRoute & { tag: string } {
  return {
    kind,
    tag,
    request: vi.fn(async () => ({ status: 200, json: { result: {} } }))
  }
}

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

describe('resolveRoute', () => {
  it('follows auto priority order: LAN > cloud > Bluetooth', async () => {
    const lan = stubRoute('lan')
    const cloud = stubRoute('cloud')
    const ble = stubRoute('bluetooth')

    const fullEntry = makeEntry({
      lan: {
        host: '192.168.1.20',
        apiUrl: 'http://192.168.1.20',
        name: 'Walnut',
        endpointId: ID_A,
        link: { phase: 'linked' }
      },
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
      },
      nearby: {
        deviceId: 'ble-1',
        endpointId: ID_A,
        device: {} as any,
        display: 'Walnut',
        localName: 'Walnut',
        advert: null,
        heardAt: Date.now()
      }
    })

    // 1. LAN wins when answering.
    const r1 = await resolveRoute(fullEntry, {
      probeLan: vi.fn(async () => true),
      lanRoute: vi.fn(() => lan),
      cloudRoute: vi.fn(() => cloud),
      bluetoothRoute: vi.fn(() => ble)
    })
    expect(r1).toBe(lan)

    // 2. Cloud wins when LAN is not answering.
    const r2 = await resolveRoute(fullEntry, {
      probeLan: vi.fn(async () => false),
      lanRoute: vi.fn(() => lan),
      cloudRoute: vi.fn(() => cloud),
      bluetoothRoute: vi.fn(() => ble)
    })
    expect(r2).toBe(cloud)

    // 3. Bluetooth is used when neither LAN nor cloud is available.
    const bleOnlyEntry = makeEntry({
      section: 'found',
      cloud: undefined,
      lan: undefined,
      nearby: fullEntry.nearby
    })
    const r3 = await resolveRoute(bleOnlyEntry, {
      lanRoute: vi.fn(() => lan),
      cloudRoute: vi.fn(() => cloud),
      bluetoothRoute: vi.fn(() => ble)
    })
    expect(r3).toBe(ble)
  })

  it('holds an explicit Bluetooth route and never falls back to LAN or cloud', async () => {
    const lanRoute = vi.fn(() => stubRoute('lan'))
    const cloudRoute = vi.fn(() => stubRoute('cloud'))
    const ble = stubRoute('bluetooth')

    const entry = makeEntry({
      route: 'bluetooth',
      lan: {
        host: '192.168.1.20',
        apiUrl: 'http://192.168.1.20',
        name: 'Walnut',
        endpointId: ID_A,
        link: { phase: 'linked' }
      },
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

    const resolved = await resolveRoute(entry, {
      lanRoute,
      cloudRoute,
      bluetoothRoute: vi.fn(() => ble)
    })
    expect(resolved).toBe(ble)
    expect(lanRoute).not.toHaveBeenCalled()
    expect(cloudRoute).not.toHaveBeenCalled()

    // When explicit Bluetooth is unavailable, it rejects with bluetooth-lost instead of falling back.
    await expect(resolveRoute(entry, {
      lanRoute,
      cloudRoute,
      bluetoothRoute: vi.fn(() => null)
    })).rejects.toMatchObject({ kind: 'bluetooth-lost', message: 'Bluetooth link lost' })
    expect(lanRoute).not.toHaveBeenCalled()
    expect(cloudRoute).not.toHaveBeenCalled()
  })

  it('uses the selected route ($httpClient) for the printer Fluidd currently has selected', async () => {
    const selected = stubRoute('selected')
    const lanRoute = vi.fn(() => stubRoute('lan'))
    const cloudRoute = vi.fn(() => stubRoute('cloud'))

    const entry = makeEntry({
      active: 'cloud',
      lan: {
        host: '192.168.1.20',
        apiUrl: 'http://192.168.1.20',
        name: 'Walnut',
        endpointId: ID_A,
        link: { phase: 'linked' }
      },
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

    const resolved = await resolveRoute(entry, {
      selectedRoute: () => selected,
      lanRoute,
      cloudRoute
    })
    expect(resolved).toBe(selected)
    expect(lanRoute).not.toHaveBeenCalled()
    expect(cloudRoute).not.toHaveBeenCalled()
  })

  it('holds an explicit chosenRoute from deps without falling back', async () => {
    const cloud = stubRoute('cloud')
    const lanRoute = vi.fn(() => stubRoute('lan'))

    const entry = makeEntry({
      lan: {
        host: '192.168.1.20',
        apiUrl: 'http://192.168.1.20',
        name: 'Walnut',
        endpointId: ID_A,
        link: { phase: 'linked' }
      },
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

    const resolved = await resolveRoute(entry, {
      chosenRoute: () => 'cloud',
      lanRoute,
      cloudRoute: () => cloud
    })
    expect(resolved).toBe(cloud)
    expect(lanRoute).not.toHaveBeenCalled()
  })

  it('probes saved LAN addresses in order and falls through to cloud when none answer', async () => {
    const lanRoute = vi.fn((url: string) => stubRoute('lan', url))
    const cloud = stubRoute('cloud')

    const entry = makeEntry({
      saved: [
        { name: 'Walnut old', apiUrl: 'http://192.168.1.10', socketUrl: 'ws://192.168.1.10/websocket', active: false },
        { name: 'Walnut new', apiUrl: 'http://192.168.1.11', socketUrl: 'ws://192.168.1.11/websocket', active: false }
      ],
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

    const probeLan = vi.fn(async (url: string) => url === 'http://192.168.1.11')
    const resolved = await resolveRoute(entry, {
      probeLan,
      lanRoute,
      cloudRoute: () => cloud
    })
    expect(resolved.kind).toBe('lan')
    expect(lanRoute).toHaveBeenCalledWith('http://192.168.1.11', entry)

    const fallback = await resolveRoute(entry, {
      probeLan: async () => false,
      lanRoute,
      cloudRoute: () => cloud
    })
    expect(fallback).toBe(cloud)
  })

  // KAN-14760: the console has lost it and it is heard: over Bluetooth, whatever its card says of it meanwhile.
  it.each([{ health: 'nearby' }, { health: 'available', radioFirst: true }] as const)('KAN-14760: a lost printer heard over Bluetooth is not asked over the cloud ($health)', async over => {
    const ble = stubRoute('bluetooth')
    const cloudRoute = vi.fn(() => stubRoute('cloud'))
    const entry = makeEntry({
      ...over,
      cloud: { id: ID_A, name: 'Walnut', model: 'Muon3D M1', version: '1.0.0', linked_at: 1, last_seen: 2, online: false, online_since: null, role: 'operator' },
      nearby: { deviceId: 'ble-1', endpointId: ID_A, device: {} as any, display: 'Walnut', localName: 'Walnut', advert: null, heardAt: Date.now() }
    })
    expect(await resolveRoute(entry, { cloudRoute, bluetoothRoute: () => ble })).toBe(ble)
    expect(cloudRoute).not.toHaveBeenCalled()
  })

  it('throws offline RouteError when no route exists', async () => {
    const entry = makeEntry({ cloud: undefined, lan: undefined, nearby: undefined, saved: [] })
    await expect(resolveRoute(entry, {})).rejects.toBeInstanceOf(RouteError)
    await expect(resolveRoute(entry, {})).rejects.toMatchObject({ kind: 'offline' })
  })

  it('uses the first non-empty trimmed saved LAN address consistently when saved[0] is blank (NIT 3)', async () => {
    const lanRoute = vi.fn((url: string) => stubRoute('lan', url))
    const entry = makeEntry({
      section: 'local',
      cloud: undefined,
      lan: undefined,
      saved: [
        { name: 'Blank', apiUrl: '   ', socketUrl: '', active: false },
        { name: 'Valid', apiUrl: '  http://192.168.1.50  ', socketUrl: 'ws://192.168.1.50/websocket', active: false }
      ]
    })

    const resolved = await resolveRoute(entry, { lanRoute })
    expect(resolved.kind).toBe('lan')
    expect(lanRoute).toHaveBeenCalledWith('http://192.168.1.50', entry)
  })
})

describe('route adapters', () => {
  it('createSelectedRoute sends Content-Type only, forwards progress, and parses JSON', async () => {
    const http: HttpClient = {
      get: vi.fn(async () => ({
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as any,
        data: JSON.stringify({ result: { status: { print_stats: { state: 'standby', filename: '' } } } })
      })),
      post: vi.fn(async (_url, _data, config) => {
        config?.onUploadProgress?.({ loaded: 5, total: 10 } as any)
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config: {} as any,
          data: JSON.stringify({ item: { path: 'a.gcode', root: 'gcodes', size: 10 } })
        }
      })
    }
    const route = createSelectedRoute(http)
    const getRes = await route.request('GET', '/printer/objects/query?print_stats=state,filename')
    expect(getRes.status).toBe(200)

    const steps: Array<[number, number | null]> = []
    const postRes = await route.request(
      'POST',
      '/server/files/upload',
      { bytes: new Uint8Array([1, 2, 3]), contentType: 'multipart/form-data; boundary=abc' },
      (sent, total) => steps.push([sent, total])
    )
    expect(postRes.status).toBe(201)
    expect(steps).toEqual([[5, 10]])
    expect(http.post).toHaveBeenCalledWith(
      '/server/files/upload',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        headers: { 'Content-Type': 'multipart/form-data; boundary=abc' }
      })
    )
  })

  it('createSelectedRoute refuses with RouteError(offline) when isSelected becomes false', async () => {
    const http: HttpClient = {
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
    let selected = true
    const route = createSelectedRoute(http, { isSelected: () => selected })
    await expect(route.request('GET', '/printer/objects/query?print_stats=state,filename')).resolves.toMatchObject({ status: 200 })
    expect(http.get).toHaveBeenCalledTimes(1)

    selected = false
    await expect(route.request('GET', '/printer/objects/query?print_stats=state,filename'))
      .rejects.toMatchObject({ name: 'RouteError', kind: 'offline' })
    await expect(route.request('POST', '/printer/print/start', { bytes: '{}', contentType: 'application/json' }))
      .rejects.toMatchObject({ name: 'RouteError', kind: 'offline' })
    expect(http.get).toHaveBeenCalledTimes(1)
    expect(http.post).not.toHaveBeenCalled()
  })

  it('createLanRoute requests the normalized LAN URL via fetchImplementation', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ result: 'ok' }), { status: 200 }))
    const route = createLanRoute('http://192.168.1.42/', { fetchImplementation: fetchImpl as unknown as typeof fetch })
    const res = await route.request('GET', '/printer/objects/query?print_stats=state,filename')
    expect(res).toEqual({ status: 200, json: { result: 'ok' } })
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://192.168.1.42/printer/objects/query?print_stats=state,filename',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('createCloudRoute uses PrinterTransport.fetch with progress and NEVER closes the shared transport', async () => {
    const close = vi.fn()
    const transport: PrinterTransport = {
      fetch: vi.fn(async (_path, _init, progress) => {
        progress?.(4, 8)
        return new Response(JSON.stringify({ item: { path: 'x.gcode', root: 'gcodes', size: 8 } }), { status: 201 })
      }),
      openWebSocket: vi.fn(),
      close
    }
    const route = createCloudRoute(transport)
    const progressCalls: Array<[number, number | null]> = []
    const res = await route.request(
      'POST',
      '/server/files/upload',
      { bytes: new Uint8Array([1, 2, 3, 4]), contentType: 'multipart/form-data; boundary=xyz' },
      (sent, total) => progressCalls.push([sent, total])
    )
    expect(res.status).toBe(201)
    expect(progressCalls).toEqual([[4, 8]])
    expect(close).not.toHaveBeenCalled()
  })

  it('createBluetoothRoute adapts { status, body: Uint8Array } and maps link errors to bluetooth-lost', async () => {
    const encoder = new TextEncoder()
    const session: BleFetchSession = {
      isOpen: () => true,
      fetch: vi.fn(async () => ({
        status: 200,
        body: encoder.encode(JSON.stringify({ result: { status: { print_stats: { state: 'standby', filename: '' } } } }))
      }))
    }
    const route = createBluetoothRoute(session)
    const res = await route.request('GET', '/printer/objects/query?print_stats=state,filename')
    expect(res.status).toBe(200)
    expect((res.json as any).result.status.print_stats.state).toBe('standby')

    const closedSession: BleFetchSession = {
      isOpen: () => false,
      fetch: vi.fn()
    }
    await expect(createBluetoothRoute(closedSession).request('GET', '/server/info'))
      .rejects.toMatchObject({ kind: 'bluetooth-lost', message: 'Bluetooth link lost' })

    // Synchronous throw from a freed WASM handle must also map to RouteError('bluetooth-lost') (NIT 5).
    const throwingSession: BleFetchSession = {
      isOpen: () => true,
      fetch: () => { throw new Error('null pointer passed to rust') }
    }
    await expect(createBluetoothRoute(throwingSession).request('GET', '/server/info'))
      .rejects.toMatchObject({ kind: 'bluetooth-lost', message: 'Bluetooth link lost' })
  })
})
