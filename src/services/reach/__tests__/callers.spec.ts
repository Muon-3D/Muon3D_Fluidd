/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * The plan's tables and its rows come from one reading of the callers (KAN-12771). These hold the callers themselves,
 * for the rows where that reading is easy to get wrong, each beside what the plan says for the same inputs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { plan } from '../plan'
import type { PlanBrowser, PlanPrinter } from '../plan'

const world = vi.hoisted(() => ({ dialled: [] as string[] }))
vi.mock('@/services/muon-cloud/iroh', async importOriginal => ({
  ...await importOriginal<object>(),
  webTransportAvailable: vi.fn(async () => true),
  dialWebTransport: vi.fn(async (url: string) => {
    world.dialled.push(url)
    throw new Error('wt: closed')
  })
}))
const activate = vi.hoisted(() => ({ local: vi.fn(), cloud: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<object>(),
  activateLocalPrinter: activate.local,
  activateCloudPrinter: activate.cloud
}))
const byAddress = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-cloud/direct-address', async importOriginal => ({
  ...await importOriginal<object>(),
  connectByAddress: byAddress
}))

const { installPrinterPages, openPrinterAt, slugForInstance } = await import('@/services/printer-pages')
const { openOnNetwork } = await import('@/services/muon-cloud/connect-in-place')
const { secureBeforePlain } = await import('@/services/muon-cloud/wt-open')
const { createPrintManySendDeps } = await import('@/services/slicer-bridge/printManyRoutes')
const { chooseRouteMode } = await import('@/services/muon-cloud/route-choice')
const { chooseRelay } = await import('@/services/secure-origin/hosted')
const { cloudState } = await import('@/services/muon-cloud/state')
const { discoveryState } = await import('@/services/muon-cloud/discovery')

const ID = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const IP = '192.168.1.20'

const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: vi.fn(), permissionLine: () => null, openFailureLine: () => null, connectByAddress: vi.fn(), directFailure: () => null }
}
const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }

const byName = (): InstanceConfig => ({ name: 'Newt ead9', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true, endpointId: ID })
const atAddress = (): InstanceConfig => ({ ...byName(), apiUrl: `http://${IP}`, socketUrl: `ws://${IP}/websocket` })

const onAccount = () => { cloudState.printers = [{ id: ID, name: 'Newt ead9', online: true, secure_name: NAME }] as never }

const HOSTED: PlanBrowser = { hosted: true, pageHost: 'control.muon3d.com', localNetwork: 'granted', webTransport: true, bluetooth: true }
const planned = (over: Partial<PlanPrinter>): PlanPrinter => ({
  open: false,
  account: { online: true },
  secureName: NAME,
  webTransport: true,
  address: null,
  plain: { known: [IP], listed: [IP] },
  plainChosen: false,
  openedPlainBefore: true,
  bluetooth: null,
  held: { mode: null, relay: false, bluetooth: false },
  ...over
})
const ways = (over: Partial<PlanPrinter>, asker: Parameters<typeof plan>[2]) => plan(planned(over), HOSTED, asker).tries.map(t => t.way)

beforeEach(() => {
  world.dialled = []
  localStorage.clear()
  sessionStorage.clear()
  chooseRouteMode(ID, 'auto')
  cloudState.printers = []
  cloudState.ready = true
  openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
  openers.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  openers.secure.connectInPlace.mockReset().mockResolvedValue({ ok: false, why: 'unreachable' })
  openers.secure.connectByAddress.mockReset().mockResolvedValue({ ok: true })
  activate.local.mockReset().mockResolvedValue(true)
  activate.cloud.mockReset().mockResolvedValue(true)
  byAddress.mockReset().mockResolvedValue({ ok: true, host: IP })
  installPrinterPages(router as unknown as VueRouter, openers)
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: [IP], secureName: NAME }]
  localStorage.setItem('muonByAddress', JSON.stringify({ [ID]: IP }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  discoveryState.cloud = []
  store.state.config.instances = []
})

describe('a reload of an account printer (openPrinterAt)', () => {
  const reload = async (entry: InstanceConfig) => {
    onAccount()
    store.state.config.instances = [entry]
    store.state.config.apiUrl = ''
    await openPrinterAt(slugForInstance(entry))
  }

  it('saved by name with the relay chosen: Muon3D, and the name is not asked', async () => {
    chooseRelay(ID)
    await reload(byName())
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(ID)
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(ways({ savedAs: 'secure-name', held: { mode: null, relay: true, bluetooth: false } }, 'reload')).toEqual(['muon3d'])
  })

  it('saved at a plain address: the account’s way, never that address', async () => {
    openers.secure.connectInPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    await reload(atAddress())
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(ID)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(ways({ savedAs: 'plain' }, 'reload')).not.toContain('plain')
  })

  it('relay chosen, then Connect locally in the menu: still Muon3D alone', async () => {
    chooseRelay(ID)
    chooseRouteMode(ID, 'lan')
    await reload(byName())
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(ID)
    expect(ways({ held: { mode: 'lan', relay: true, bluetooth: false } }, 'reload')).toEqual(['muon3d'])
  })
})

describe('what is asked before a plain address (secureBeforePlain)', () => {
  it('dials WebTransport even with the relay chosen', async () => {
    vi.stubGlobal('WebTransport', class {})
    discoveryState.cloud = [{ ...discoveryState.cloud[0], wt: { port: 7128, cert_hashes: ['abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='] } }] as never
    chooseRelay(ID)
    await secureBeforePlain({ printerId: ID, label: 'Newt' })
    expect(world.dialled.length).toBeGreaterThan(0)
    expect(ways({ held: { mode: null, relay: true, bluetooth: false } }, 'account-card')).toEqual(['muon3d', 'webtransport', 'plain'])
  })
})

describe('the signed-out list (openOnNetwork)', () => {
  const click = () => openOnNetwork({ name: NAME, label: 'Newt', printerId: ID })
  const gated = () => plan(planned({ account: null }), HOSTED, 'signed-out').tries.find(t => t.way === 'plain')?.nameGate

  it('does not go on to the address when the browser blocked the name', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'denied' }) } })
    await click()
    expect(byAddress).not.toHaveBeenCalled()
    expect(gated()).toBe(true)
  })

  it('does not go on to the address when the name answered and the printer would not open', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"result":{}}', { status: 200 })))
    activate.local.mockResolvedValue(false)
    await click()
    expect(byAddress).not.toHaveBeenCalled()
  })
})

describe('printing to several (createPrintManySendDeps)', () => {
  const SAVED = `http://${IP}`
  const entry = { key: 'k', name: 'Newt', endpointId: ID, saved: [{ ...atAddress() }] } as unknown as DirectoryEntry
  const chosen = () => createPrintManySendDeps({ http: {} as never, remote: () => false, apiUrl: () => SAVED, endpointId: () => ID })
    .routeDeps.chosenRoute!(entry)

  it('leaves a session on this network when Muon3D is held, and keeps it when this network is held', () => {
    chooseRouteMode(ID, 'cloud')
    expect(chosen()).toBe('cloud')
    chooseRouteMode(ID, 'lan')
    expect(chosen()).toBeNull()
    expect(ways({ open: true, movingFrom: 'lan', held: { mode: 'cloud', relay: false, bluetooth: false } }, 'print')).toEqual(['muon3d'])
    expect(ways({ open: true, movingFrom: 'lan', held: { mode: 'lan', relay: false, bluetooth: false } }, 'print')).toEqual(['current'])
  })
})
