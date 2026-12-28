/**
 * @vitest-environment node
 *
 * Today's order of ways for printing to several printers (KAN-12771), pinned before it moves to the one plan in step 2.
 * The real `resolveRoute` with the real wiring; only the transports are stood in for, and each notes that it was tried.
 * This path sets no time limit of its own on any way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { resolveRoute } from '@/services/print-many'

const ID = 'a'.repeat(64)
const SAVED = 'http://192.168.1.30'
const ANSWERING = 'http://192.168.1.20'

const tried = vi.hoisted(() => [] as string[])
const given = vi.hoisted(() => ({
  mode: 'auto' as 'auto' | 'lan' | 'cloud' | 'ble',
  heldBluetooth: false,
  cloudFails: false,
  otherAnswers: false
}))

vi.mock('@/services/muon-cloud/identity-check', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/identity-check')>(),
  verifyLocalIdentity: vi.fn(async (apiUrl: string) => {
    tried.push(`lan ${apiUrl}`)
    return { verdict: given.otherAnswers ? 'mismatch' : 'match' }
  })
}))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, config: {} },
  cloudPrinterConnection: vi.fn(async () => {
    tried.push('muon3d')
    if (given.cloudFails) throw new Error('no relay')
    return {}
  })
}))
vi.mock('@/services/muon-cloud/iroh', () => ({
  browserEndpoint: vi.fn(async () => ({ connect: vi.fn(async () => ({ close: vi.fn() })) }))
}))
vi.mock('@/services/muon-ble/link', () => {
  const link = () => {
    tried.push('bluetooth')
    return { printerId: 'a'.repeat(64), isOpen: () => true, disconnect: async () => {}, closed: new Promise<void>(() => {}) }
  }
  return {
    bluetoothRouteFor: vi.fn(async () => link()),
    openBleLink: vi.fn(async () => link()),
    takesBleLinks: () => true,
    wantsBluetoothFor: () => given.heldBluetooth
  }
})
vi.mock('@/services/muon-cloud/relay', () => ({ relayUrlForBluetooth: () => 'https://relay.example.test' }))
vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch: vi.fn() }))
vi.mock('@/services/muon-cloud/route-choice', () => ({ routeMode: () => given.mode }))
vi.mock('@/services/muon-cloud/activate', () => ({ activationState: { switching: null } }))

const { createPrintManySendDeps } = await import('../printManyRoutes')

const account = (online: boolean) => ({ id: ID, name: 'Walnut', online, secure_name: 'abc.muonlan.net' }) as unknown as DirectoryEntry['cloud']
const lan = { host: '192.168.1.20', apiUrl: ANSWERING, name: 'Walnut', endpointId: ID } as unknown as DirectoryEntry['lan']
const nearby = { deviceId: 'ble-1', endpointId: ID, device: {}, display: 'Walnut' } as unknown as DirectoryEntry['nearby']
const saved = [{ name: 'Walnut', apiUrl: SAVED, socketUrl: '', active: false, endpointId: ID }] as DirectoryEntry['saved']

function entry (over: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return {
    key: `cloud:${ID}`,
    section: 'cloud',
    name: 'Walnut',
    endpointId: ID,
    health: 'online',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    ...over
  }
}

/** The ways tried, in order, then how it ended. `open`: the address Control is on now. */
async function order (e: DirectoryEntry, open = ''): Promise<string[]> {
  const { routeDeps } = createPrintManySendDeps({
    http: { get: vi.fn(), post: vi.fn() } as any,
    remote: () => false,
    apiUrl: () => open,
    endpointId: () => open ? ID : null
  })
  const end = await resolveRoute(e, routeDeps).then(route => `uses ${route.kind}`, () => 'fails')
  return [...tried, end]
}

beforeEach(() => {
  tried.length = 0
  Object.assign(given, { mode: 'auto', heldBluetooth: false, cloudFails: false, otherAnswers: false })
})

describe('print-many, no route held', () => {
  it('takes an address the printer answers on, before Muon3D and Bluetooth', async () => {
    expect(await order(entry({ lan, saved, cloud: account(true), nearby }))).toEqual([`lan ${ANSWERING}`, 'uses lan'])
  })

  it('does not go on when another printer answers at the address', async () => {
    given.otherAnswers = true
    expect(await order(entry({ lan, cloud: account(true), nearby }))).toEqual([`lan ${ANSWERING}`, 'fails'])
  })

  it('leaves a saved address alone when the printer is on the account', async () => {
    expect(await order(entry({ saved, cloud: account(true) }))).toEqual(['muon3d', 'uses cloud'])
  })

  it('uses a saved address when the printer is on no account', async () => {
    expect(await order(entry({ saved, nearby }))).toEqual([`lan ${SAVED}`, 'uses lan'])
  })

  it('does not ask for the secure name', async () => {
    expect(await order(entry({ cloud: account(true) }))).toEqual(['muon3d', 'uses cloud'])
  })

  it('does not go on to Bluetooth when Muon3D fails', async () => {
    given.cloudFails = true
    expect(await order(entry({ cloud: account(true), nearby }))).toEqual(['muon3d', 'fails'])
  })

  it('asks Muon3D about a printer listed offline', async () => {
    expect(await order(entry({ cloud: account(false), health: 'offline' }))).toEqual(['muon3d', 'uses cloud'])
  })

  it('takes Bluetooth alone for a printer listed offline that is heard nearby', async () => {
    expect(await order(entry({ cloud: account(false), health: 'nearby', nearby }))).toEqual(['bluetooth', 'uses bluetooth'])
  })

  it('takes Bluetooth for a printer on no account with no address', async () => {
    expect(await order(entry({ nearby }))).toEqual(['bluetooth', 'uses bluetooth'])
  })

  it('has no way to a printer with none of these', async () => {
    expect(await order(entry())).toEqual(['fails'])
  })

  it('uses the open session for the printer Control is on', async () => {
    expect(await order(entry({ saved, cloud: account(true) }), SAVED)).toEqual(['uses selected'])
  })
})

describe('print-many, a route held', () => {
  const everything = { lan, saved, cloud: account(true), nearby }

  it.each([
    ['lan', [`lan ${ANSWERING}`, 'uses lan']],
    ['cloud', ['muon3d', 'uses cloud']],
    ['ble', ['bluetooth', 'uses bluetooth']]
  ] as const)('%s: that way and no other', async (mode, expected) => {
    given.mode = mode
    expect(await order(entry(everything))).toEqual(expected)
  })

  it('takes Bluetooth alone where the link holds Bluetooth for it', async () => {
    given.heldBluetooth = true
    expect(await order(entry(everything))).toEqual(['bluetooth', 'uses bluetooth'])
  })

  it('fails with this network held and no address', async () => {
    given.mode = 'lan'
    expect(await order(entry({ cloud: account(true), nearby }))).toEqual(['fails'])
  })

  it('uses the open session when it is on this network and this network is held', async () => {
    given.mode = 'lan'
    expect(await order(entry(everything), SAVED)).toEqual(['uses selected'])
  })

  it('leaves an open session on this network when Muon3D is held', async () => {
    given.mode = 'cloud'
    expect(await order(entry(everything), SAVED)).toEqual(['muon3d', 'uses cloud'])
  })
})
