/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: on the hosted page the local order is secure name, then WebTransport, then the address over plain http
 * (labelled "not encrypted"), then the relay. WebTransport needs no account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { connectByAddress } from '@/services/muon-cloud/direct-address'
import { openOverWebTransport } from '@/services/muon-cloud/wt-route'
import { byAddressSuffix, directAddressState } from '@/services/muon-cloud/direct-address-state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { chooseRouteMode } from '@/services/muon-cloud/route-choice'
import { forgetSecureReach } from '@/services/secure-origin/hosted'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: vi.fn() }))
vi.mock('@/services/muon-cloud/direct-address', async (orig) => ({ ...(await orig<object>()), connectByAddress: vi.fn() }))
vi.mock('@/services/muon-cloud/wt-route', async (orig) => ({ ...(await orig<object>()), openOverWebTransport: vi.fn() }))
const inPlace = vi.mocked(connectInPlace)
const byAddress = vi.mocked(connectByAddress)
const overWt = vi.mocked(openOverWebTransport)

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const NAME = 'abcdefghijklmnopqrst.muonlan.net'
const H = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
const wt = { port: 7128, cert_hashes: [H] }

const linked = { key: 'cloud:p1', section: 'cloud', name: 'Boxwood', endpointId: 'p1', health: 'online', detail: '', host: null, active: null, linkedTo: 'mine', saved: [], cloud: { id: 'p1', online: true, secure_name: NAME } } as unknown as DirectoryEntry
// A printer not on any account: no `cloud`, no secure name.
const open = { key: 'found:p1', section: 'found', name: 'Sloe b26d', endpointId: 'p1', health: 'online', detail: '', host: null, active: null, saved: [] } as unknown as DirectoryEntry

const component = () => ({
  notice: null as string | null,
  askMuonLocal: false,
  routeProblem: null as unknown,
  routeProblemUrl: null as string | null,
  routeProblemEntry: null as unknown,
  holdKey: null as string | null,
  busyKey: null as string | null,
  $store: { state: { socket: { open: false, ready: false }, config: {} } },
  run: vi.fn(async (_k: string, work: () => Promise<boolean>) => { await work() }),
  afterOpen: vi.fn(),
  localRouteFor: methods.localRouteFor,
  connectLocalFromHostedPage: methods.connectLocalFromHostedPage,
  connectByAddressFor: methods.connectByAddressFor,
  failRoute: methods.failRoute,
  connectCloud: vi.fn(async () => true),
  connectOverBluetooth: vi.fn()
})

function nearby (over: Record<string, unknown> = {}) {
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: NAME, wt, ...over }] as never
}

beforeEach(() => {
  forgetSecureReach()
  sessionStorage.clear()
  chooseRouteMode('p1', 'auto')
  inPlace.mockReset()
  byAddress.mockReset()
  overWt.mockReset()
  directAddressState.host = null
  ;(window as any).WebTransport = class {}
  nearby()
})
afterEach(() => { delete (window as any).WebTransport })

describe('route order on the hosted page', () => {
  it('the secure name working means WebTransport is not tried', async () => {
    inPlace.mockResolvedValue({ ok: true })
    const c = component()
    expect(await methods.openCloudEntry.call(c, linked)).toBe(true)
    expect(overWt).not.toHaveBeenCalled()
    expect(byAddress).not.toHaveBeenCalled()
  })

  it('the name failing and a valid wt: WebTransport opens it, and the address is not tried', async () => {
    inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    overWt.mockResolvedValue(true)
    const c = component()
    expect(await methods.openCloudEntry.call(c, linked)).toBe(true)
    expect(overWt).toHaveBeenCalledWith({ printerId: 'p1', label: 'Boxwood', endpointId: 'p1' }, { addrs: ['192.168.1.20'], wt })
    expect(byAddress).not.toHaveBeenCalled()
    expect(byAddressSuffix('http://192.168.1.20')).toBe('')
  })

  it('WebTransport failing goes to the address, which stays labelled not encrypted', async () => {
    inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    overWt.mockResolvedValue(false)
    byAddress.mockImplementation(async () => { directAddressState.host = '192.168.1.20'; return { ok: true, host: '192.168.1.20' } })
    const c = component()
    expect(await methods.openCloudEntry.call(c, linked)).toBe(true)
    expect(overWt).toHaveBeenCalled()
    expect(byAddress).toHaveBeenCalled()
    localStorage.setItem('muonByAddress', JSON.stringify({ p1: '192.168.1.20' }))
    expect(byAddressSuffix('http://192.168.1.20')).toBe(' (by address, not encrypted)')
  })

  it('with no WebTransport in the browser the route is skipped', async () => {
    delete (window as any).WebTransport
    inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    byAddress.mockResolvedValue({ ok: true, host: '192.168.1.20' })
    const c = component()
    await methods.openCloudEntry.call(c, linked)
    expect(overWt).not.toHaveBeenCalled()
    expect(byAddress).toHaveBeenCalled()
  })

  it('with no valid wt on the entry the route is skipped', async () => {
    nearby({ wt: null })
    inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    byAddress.mockResolvedValue({ ok: true, host: '192.168.1.20' })
    await methods.openCloudEntry.call(component(), linked)
    expect(overWt).not.toHaveBeenCalled()
  })
})

describe('a printer that is on no account (Open)', () => {
  it('Connect locally uses WebTransport with no secure name and no sign-in', async () => {
    nearby({ secureName: null })
    overWt.mockResolvedValue(true)
    const c = component()
    const route = (methods.localRouteFor as Fn).call(c, open)
    expect(await methods.connectLocalFromHostedPage.call(c, open, route, false)).toBe(true)
    expect(inPlace).not.toHaveBeenCalled()
    expect(overWt).toHaveBeenCalledWith({ printerId: 'p1', label: 'Sloe b26d', endpointId: 'p1' }, { addrs: ['192.168.1.20'], wt })
    expect(byAddress).not.toHaveBeenCalled()
  })

  it('falls to the address, with the notice kept, when WebTransport does not answer', async () => {
    nearby({ secureName: null })
    overWt.mockResolvedValue(false)
    byAddress.mockResolvedValue({ ok: true, host: '192.168.1.20' })
    const c = component()
    const route = (methods.localRouteFor as Fn).call(c, open)
    expect(await methods.connectLocalFromHostedPage.call(c, open, route, false)).toBe(true)
    expect(byAddress).toHaveBeenCalled()
  })
})
