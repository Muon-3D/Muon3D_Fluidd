/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-5459: a printer beside this browser that is not on the account connects in place on its own secure name, for
 * anyone, when the service's nearby list gives one. The tab never goes to a printer's address.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import { discoveryState } from '@/services/muon-cloud/discovery'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: vi.fn() }))
const inPlace = vi.mocked(connectInPlace)

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const NAME = 'abcdefghijklmnopqrst.muonlan.net'

// A found printer: not on the account, so no `cloud`; it is known by the service's id.
const found = { key: 'found:p1', section: 'found', name: 'Sloe b26d', endpointId: 'p1', health: 'online', detail: '', host: null, active: null, saved: [] } as unknown as DirectoryEntry

const run = async (_key: string, work: () => Promise<boolean>) => { await work() }
const component = () => ({
  $store: { state: { socket: { open: false, ready: false } } },
  run,
  notice: '',
  askMuonLocal: false,
  routeProblem: null as { choices: Array<{ id: string }> } | null,
  routeProblemEntry: null as unknown,
  failRoute: methods.failRoute,
  localRouteFor: methods.localRouteFor,
  connectLocalFromHostedPage: methods.connectLocalFromHostedPage,
  connectByAddressFor: methods.connectByAddressFor
})

function nearby (secureName: string | null) {
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: 'p1', name: 'Sloe b26d', model: 'M1', linked: true, localAddrs: ['192.168.1.20'], secureName }]
}

describe('Connect locally for a nearby printer that is not on the account', () => {
  beforeEach(() => { inPlace.mockReset() })

  it('connects in place on its secure name when it answers', async () => {
    nearby(NAME)
    inPlace.mockResolvedValue({ ok: true })
    const c = component()
    const route = (methods.localRouteFor as Fn).call(c, found)
    expect(route).toEqual({ kind: 'secure', name: NAME })
    expect(await methods.connectLocalFromHostedPage.call(c, found, route, false)).toBe(true)
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: NAME, label: 'Sloe b26d' }))
    expect(c.askMuonLocal).toBe(false)
  })

  it('explains the browser\u2019s local network question before the dial raises it (KAN-12812)', async () => {
    nearby(NAME)
    vi.stubGlobal('navigator', { ...navigator, permissions: { query: async () => ({ state: 'prompt' }) } })
    const c = component()
    let said = ''
    inPlace.mockImplementation(async () => { said = c.notice; return { ok: true } })
    await methods.connectLocalFromHostedPage.call(c, found, (methods.localRouteFor as Fn).call(c, found), false)
    expect(said).toBe(LNA_PREPROMPT)
    expect(c.notice).toBe(null)
    vi.unstubAllGlobals()
  })

  it('KAN-13772: in Safari nothing says that Chrome will ask', async () => {
    nearby(NAME)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', permissions: { query: async () => ({ state: 'prompt' }) } })
    const c = component()
    let said: string | null = 'not asked'
    inPlace.mockImplementation(async () => { said = c.notice; return { ok: true } })
    await methods.connectLocalFromHostedPage.call(c, found, (methods.localRouteFor as Fn).call(c, found), false)
    expect(said).not.toBe(LNA_PREPROMPT)
    vi.unstubAllGlobals()
  })

  it('with nothing else to try, offers another try and the linking, never the printer\'s own address', async () => {
    nearby(NAME)
    inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    const c = component()
    await methods.connectLocalFromHostedPage.call(c, found, (methods.localRouteFor as Fn).call(c, found), false)
    expect(c.routeProblem?.choices.map(x => x.id)).toEqual(expect.arrayContaining(['retry', 'link']))
    // A router that drops the name is not the muon3d.local question's case (as before KAN-14059).
    expect(c.askMuonLocal).toBe(false)
  })

  it('without a secure name from the console there is no local route from this page', () => {
    nearby(null)
    const route = (methods.localRouteFor as Fn).call(component(), found) as { kind: string }
    expect(route.kind).toBe('page')
  })

  it('ignores a name outside our zone', () => {
    nearby('abcdefghijklmnopqrst.example.com')
    const route = (methods.localRouteFor as Fn).call(component(), found) as { kind: string }
    expect(route.kind).toBe('page')
  })
})
