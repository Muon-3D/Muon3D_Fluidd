/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a click, on the https page, on a saved printer that has no secure name. KAN-9478 moved a stale saved
 * address to the nearby secure name; this printer has none, and nothing was ever asked of it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { connectByAddress } from '@/services/muon-cloud/direct-address'
import { activationState } from '@/services/muon-cloud/activate'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { forgetPlainMemory } from '@/services/muon-cloud/plain-choice'
import { printerPagesState, resolveSlug } from '@/services/printer-pages'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: vi.fn() }))
vi.mock('@/services/muon-cloud/direct-address', async (orig) => ({ ...(await orig<object>()), connectByAddress: vi.fn() }))
const inPlace = vi.mocked(connectInPlace)
const direct = vi.mocked(connectByAddress)

const FERRET = 'fe44'.repeat(16)
const LABEL = 'abcdefghijklmnopqrst.muonlan.net'
const beside = { printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: ['192.168.137.177'], secureName: null }
const entry = (o: Partial<DirectoryEntry> = {}, saved: object = {}) => ({
  key: 'local:ferret',
  section: 'local',
  name: 'Ferret · 80ED',
  endpointId: FERRET,
  health: 'available',
  detail: 'On this network',
  host: null,
  active: null,
  linkedTo: 'none',
  saved: [{ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: FERRET, ...saved }],
  ...o
}) as unknown as DirectoryEntry

function component () {
  const c: Record<string, unknown> = {
    ...methods,
    notice: null,
    routeProblem: null,
    routeProblemUrl: null,
    routeProblemEntry: null,
    askMuonLocal: false,
    refusedKey: null,
    busyKey: null,
    openingRoute: null,
    holdKey: null,
    afterOpen: vi.fn(),
    connectCloud: vi.fn(async () => true),
    $store: { state: { socket: { open: false, ready: false }, config: { apiUrl: '' }, server: {} } }
  }
  return c as Record<string, any>
}

const chromeUa = 'Mozilla/5.0 (X11) Chrome/150.0.0.0 Safari/537.36'
beforeEach(() => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => chromeUa })
  forgetPlainMemory()
  printerPagesState.typed = null
  localStorage.clear()
  sessionStorage.clear()
  activationState.error = null
  activationState.mismatch = null
  discoveryState.cloud = [beside] as never
  discoveryState.cloudChecked = true
  ;(discoveryState as { cloudAt?: number }).cloudAt = Date.now()
  inPlace.mockReset().mockResolvedValue({ ok: false, why: 'unreachable' })
  direct.mockReset().mockResolvedValue({ ok: true, host: '192.168.137.177' })
})

describe('a click on the card', () => {
  it('asks its .local name, where the service lists it, and the saved address, held to its EndpointId, and opens it', async () => {
    const c = component()
    await c.openLocalEntry(entry())
    expect(inPlace).not.toHaveBeenCalled()
    expect(direct).toHaveBeenCalledWith(expect.objectContaining({ printerId: FERRET, addrs: ['muon-ferret-80ed.local', '192.168.137.177', '192.168.2.3'] }))
    expect(c.afterOpen).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
    expect(c.askMuonLocal).toBe(false)
  })

  it('does so when the service does not list it at all', async () => {
    discoveryState.cloud = []
    await component().openLocalEntry(entry())
    expect(direct.mock.calls[0][0].addrs).toEqual(['muon-ferret-80ed.local', '192.168.2.3'])
  })

  it('found nowhere: says where it looked and offers the printer\'s own page, not the shared muon3d.local question', async () => {
    direct.mockResolvedValue({ ok: false, why: 'unreachable', tried: ['muon-ferret-80ed.local', '192.168.2.3'] })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toBe("Couldn't find Ferret · 80ED on this network. Tried muon-ferret-80ed.local and 192.168.2.3.")
    expect(c.routeProblem.detail).toContain('add it again')
    expect(c.routeProblem.choices.map((x: { id: string }) => x.id)).toContain('open-page')
    expect(c.routeProblemUrl).toBe('http://muon-ferret-80ed.local/')
    expect(c.askMuonLocal).toBe(false)
  })

  it.each([
    ['blocked', /set to keep control\.muon3d\.com away from devices on your network/],
    ['asking', /needs your permission/],
    ['unsupported', /This browser can't reach/]
  ] as const)('%s by the browser: says that, and offers its page where the service lists it', async (why, line) => {
    direct.mockResolvedValue({ ok: false, why })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toMatch(line)
    expect(c.routeProblemUrl).toBe('http://192.168.137.177/')
  })

  it('another printer has its old address: that is what is said', async () => {
    direct.mockImplementation(async () => {
      activationState.error = 'This address now reaches a different printer.'
      activationState.mismatch = { wanted: FERRET, foundId: 'x', foundName: 'Cutter', host: '192.168.2.3' }
      return { ok: false, why: 'mismatch', tried: ['192.168.2.3'] }
    })
    const c = component()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toBe('This address now reaches a different printer.')
    expect(c.routeProblem.detail).toContain('add it again')
    expect(c.routeProblem.choices.map((x: { id: string }) => x.id)).toContain('open-page')
    expect(c.askMuonLocal).toBe(false)
  })
})

describe('a saved printer with a secure name (KAN-9478 unchanged)', () => {
  it('the nearby secure name still comes first, and nothing is asked over http when it answers', async () => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    inPlace.mockResolvedValue({ ok: true })
    await component().openLocalEntry(entry())
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: LABEL }))
    expect(direct).not.toHaveBeenCalled()
  })

  it('saved at a name with an old address in it and not listed: its stable name, then its plain ways', async () => {
    discoveryState.cloud = []
    const e = entry({}, { apiUrl: `https://192-168-2-3.${LABEL}`, mdnsHost: 'muon-ferret-80ed.local' })
    await component().openLocalEntry(e)
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: LABEL }))
    expect(direct.mock.calls[0][0].addrs).toEqual(['muon-ferret-80ed.local'])
  })
})

describe('a saved printer with a secure name that does not answer', () => {
  beforeEach(() => { discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never })

  it('heard over Bluetooth: Bluetooth, and its plain address only if that fails', async () => {
    const c = component()
    c.connectOverBluetooth = vi.fn(async () => true)
    await c.openLocalEntry(entry({ nearby: { device: {} } as never }))
    expect(c.connectOverBluetooth).toHaveBeenCalledOnce()
    expect(direct).not.toHaveBeenCalled()
    c.connectOverBluetooth = vi.fn(async () => false)
    expect(await c.openLocalEntry(entry({ nearby: { device: {} } as never }))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
  })

  it('"Connect locally", picked by the person: its plain address right after the name', async () => {
    const c = component()
    expect(await c.connectLocal(entry({ nearby: { device: {} } as never }))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
  })
})

describe('a printer of the account, linked or shared', () => {
  const cloud = (online: boolean) => ({ section: 'cloud', key: 'cloud:ferret', linkedTo: 'mine', cloud: { id: FERRET, name: 'Ferret · 80ED', online, secure_name: LABEL } }) as never

  it('the secure name blocked: Muon3D carries it, and its plain address is never asked (no downgrade)', async () => {
    const c = component()
    await c.openCloudEntry(entry(cloud(true)))
    expect(c.connectCloud).toHaveBeenCalledOnce()
    expect(direct).not.toHaveBeenCalled()
  })

  it('the secure name blocked and Muon3D failing too: only then its plain address (KAN-6283)', async () => {
    const c = component()
    c.connectCloud = vi.fn(async () => false)
    expect(await c.openCloudEntry(entry(cloud(true)))).toBe(true)
    expect(c.connectCloud.mock.invocationCallOrder[0]).toBeLessThan(direct.mock.invocationCallOrder[0])
  })

  it('no internet: Muon3D has it offline, so its plain address at once', async () => {
    const c = component()
    expect(await c.openCloudEntry(entry(cloud(false)))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('a refusal over the cloud is the answer: no plain address after it', async () => {
    const c = component()
    c.connectCloud = vi.fn(async () => { c.refusedKey = 'cloud:ferret'; return false })
    await c.openCloudEntry(entry(cloud(true)))
    expect(direct).not.toHaveBeenCalled()
  })

  it('refused on its own network, where the request carries no Muon3D session: Muon3D is tried, and "no access" is not said', async () => {
    inPlace.mockRejectedValue({ status: 403 })
    direct.mockRejectedValue({ status: 403 })
    const c = component()
    await c.openCloudEntry(entry(cloud(true)))
    expect(c.connectCloud).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
  })

  it('refused on its own network with no other route: the refusal stands', async () => {
    inPlace.mockRejectedValue({ status: 403 })
    const c = component()
    await c.openCloudEntry(entry(cloud(false)))
    expect(c.routeProblem).toMatchObject({ access: { printerId: FERRET } })
  })
})

describe('no secure way in, and no "Connect anyway" pressed (KAN-13413)', () => {
  const asked = () => {
    direct.mockResolvedValue({ ok: false, why: 'unencrypted', tried: ['192.168.137.177'] })
    const c = component()
    c.$router = { push: vi.fn(async () => {}) }
    c.$route = { params: {} }
    c.$emit = vi.fn()
    return c
  }

  it('goes to the printer’s own page, where the reason, the choice and its emergency stop are; no question here', async () => {
    const c = asked()
    await c.openLocalEntry(entry())
    expect(c.$router.push).toHaveBeenCalledWith('/ferret-80ed')
    expect(c.routeProblem).toBeNull()
    expect(c.askMuonLocal).toBe(false)
    expect(c.afterOpen).not.toHaveBeenCalled()
  })

  it('an automatic move takes nobody anywhere', async () => {
    const c = asked()
    await c.connectByAddressFor(entry(), FERRET, true)
    expect(c.$router.push).not.toHaveBeenCalled()
  })

  it('where a page cannot be gone to (the print picker), the same sentence and "Connect anyway" there', async () => {
    const c = asked()
    c.leavesForPage = () => false
    await c.openLocalEntry(entry())
    expect(c.$router.push).not.toHaveBeenCalled()
    expect(c.routeProblem.line).toMatch(/^There is no secure connection to Ferret · 80ED right now, because /)
    expect(c.routeProblem.choices).toContainEqual({ id: 'plain', label: 'Connect anyway' })
    // What it means and how long it counts, as on the printer's page.
    expect(c.routeProblem.detail).toContain("Others on this network could see or change what's sent.")
    expect(c.routeProblem.detail).toContain('this tab remembers it for Ferret · 80ED at this address for up to 1 hour')
  })

  const picker = () => {
    const c = asked()
    c.leavesForPage = () => false
    return c
  }
  const anyway = { id: 'plain', label: 'Connect anyway' }

  it.each([
    ['hidden by the network', { ok: false, why: 'unreachable' }],
    ['too slow', { ok: false, why: 'slow', probe: Promise.resolve('late') }]
  ])('in the print picker, a secure name %s: the question, not another reason with its button', async (_what, answer) => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    inPlace.mockResolvedValueOnce(answer as never).mockResolvedValue({ ok: false, why: 'late' })
    const c = picker()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.line).toMatch(/^There is no secure connection to Ferret · 80ED right now, because /)
    expect(c.routeProblem.detail).toContain('In a new tab, or on another network, we ask again.')
    expect(c.routeProblem.choices).toContainEqual(anyway)
  })

  it('in the print picker, an account printer that Muon3D cannot carry: the question too', async () => {
    discoveryState.cloud = [{ ...beside, secureName: LABEL }] as never
    const c = picker()
    c.connectCloud = vi.fn(async () => false)
    await c.openCloudEntry(entry({ section: 'cloud', key: 'cloud:ferret', linkedTo: 'mine', cloud: { id: FERRET, name: 'Ferret · 80ED', online: true, secure_name: LABEL } } as never))
    expect(c.routeProblem.detail).toContain('up to 1 hour')
    expect(c.routeProblem.choices).toContainEqual(anyway)
    expect(c.askMuonLocal).toBe(false)
  })

  it('no "Connect anyway" under what stopped another route, also after the question', async () => {
    const c = picker()
    await c.openLocalEntry(entry())
    expect(c.routeProblem.choices).toContainEqual(anyway)
    c.failRoute(entry(), 'cloud', "Couldn't connect over the cloud.")
    expect(c.routeProblem.line).toBe("Couldn't connect over the cloud.")
    expect(c.routeProblem.choices).not.toContainEqual(anyway)
    direct.mockResolvedValue({ ok: false, why: 'blocked' })
    await c.openLocalEntry(entry())
    expect(c.routeProblem.choices).not.toContainEqual(anyway)
  })

  it('an address typed in goes to its page too, and is not opened from here', async () => {
    const c = asked()
    c.run = vi.fn()
    await c.openInstance({ name: '', apiUrl: 'http://192.168.2.77', socketUrl: 'ws://192.168.2.77/websocket', active: false })
    expect(c.run).not.toHaveBeenCalled()
    expect(c.$router.push).toHaveBeenCalledOnce()
    const slug = c.$router.push.mock.calls[0][0].slice(1)
    expect(resolveSlug(slug)).toMatchObject({ kind: 'local', instance: { apiUrl: 'http://192.168.2.77' } })
  })
})
