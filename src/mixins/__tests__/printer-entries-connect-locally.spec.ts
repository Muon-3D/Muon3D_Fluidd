/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-2529: Connect locally from the hosted page.
 */
import { chooseRouteMode, routeMode } from '@/services/muon-cloud/route-choice'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { forgetSecureReach } from '@/services/secure-origin/hosted'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { rememberAddresses } from '@/services/muon-cloud/known-addresses'
import { nearbyState } from '@/services/muon-ble/nearby'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { connectByAddress, LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: vi.fn() }))
const inPlace = vi.mocked(connectInPlace)
vi.mock('@/services/muon-cloud/direct-address', async (orig) => ({ ...(await orig<object>()), connectByAddress: vi.fn() }))
const direct = vi.mocked(connectByAddress)
vi.mock('@/services/muon-ble/webBluetooth', async (orig) => ({ ...(await orig<object>()), bluetoothSupport: vi.fn() }))
const bluetooth = vi.mocked(bluetoothSupport)
const withBluetooth = () => bluetooth.mockReturnValue({ supported: true })

const NAME = 'abcdefghijklmnopqrst.muonlan.net'

const entry = (secureName: string | null): DirectoryEntry => ({
  key: 'cloud:p1',
  section: 'cloud',
  name: 'Boxwood',
  endpointId: 'p1',
  health: 'online',
  detail: '',
  host: null,
  active: null,
  linkedTo: 'mine',
  saved: [],
  cloud: { id: 'p1', online: true, secure_name: secureName }
} as unknown as DirectoryEntry)

const component = () => ({
  notice: null as string | null,
  routeProblemEntry: null as unknown,
  askMuonLocal: false,
  accountDialog: false,
  routeProblem: null as { line: string, detail?: string, choices: Array<{ id: string, label?: string }> } | null,
  failRoute: methods.failRoute,
  $store: { state: { socket: { open: false, ready: false } } },
  afterOpen: vi.fn(),
  run: vi.fn(async (_k: string, work: () => Promise<boolean>) => { await work() }),
  localRouteFor: methods.localRouteFor,
  connectLocalFromHostedPage: methods.connectLocalFromHostedPage,
  connectByAddressFor: methods.connectByAddressFor,
  connectCloud: vi.fn()
})

const action = (c: ReturnType<typeof component>, e: DirectoryEntry) =>
  (methods.cloudActions.call(c, e) as Array<{ id: string, disabled?: boolean, hint?: string }>).find(a => a.id === 'connect-local')!

const nav = vi.fn()
beforeEach(() => {
  forgetSecureReach()
  sessionStorage.clear()
  localStorage.removeItem('muonKnownLanAddrs')
  nav.mockReset()
  inPlace.mockReset()
  inPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
  bluetooth.mockReset()
  bluetooth.mockReturnValue({ supported: false, reason: 'unsupported' })
  direct.mockReset()
  direct.mockResolvedValue({ ok: false, why: 'unsupported' })
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
  vi.unstubAllGlobals()
})

describe('Connect locally on the hosted page (KAN-2529, KAN-5459)', () => {
  it('with a secure name: enabled, and connects in place, with no change of address', async () => {
    inPlace.mockResolvedValue({ ok: true })
    const c = component()
    const e = entry(NAME)
    expect(action(c, e)).toMatchObject({ disabled: false, hint: 'Connects on your network, in this tab' })
    await methods.connectLocal.call(c, e)
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: NAME }))
    expect(nav).not.toHaveBeenCalled()
    expect(c.routeProblem).toBeNull()
  })

  it('picked, a secure name that does not answer for a printer the service does not put here: another network, no sign-in, no muon3d.local', async () => {
    const c = component()
    await methods.connectLocal.call(c, entry(NAME))
    expect(nav).not.toHaveBeenCalled()
    expect(c.routeProblem?.line).toBe("This printer isn't on your network.")
    expect(c.routeProblem?.choices.map(x => x.id)).toEqual(['retry', 'cloud'])
    expect(c.connectCloud).not.toHaveBeenCalled()
    expect(c.accountDialog).toBe(false)
  })

  it.each([
    ['unsupported', "Couldn't connect locally."],
    ['unreachable', "Couldn't find Boxwood on this network. Tried 192.168.137.178."]
  ] as const)('a remembered address with no listing, %s', async (why, line) => {
    const c = component()
    const ip = '192.168.137.178'
    const e = entry(NAME)
    rememberAddresses('p1', [ip])
    direct.mockResolvedValue(why === 'unsupported' ? { ok: false, why } : { ok: false, why, tried: [ip] })
    await methods.connectLocal.call(c, e)
    expect(inPlace.mock.invocationCallOrder[0]).toBeLessThan(direct.mock.invocationCallOrder[0])
    expect(direct.mock.calls[0][0].addrs).toEqual([ip])
    expect(c.routeProblem?.line).toBe(line)
    expect(c.routeProblem?.choices.map(x => x.id)).toEqual(['retry', 'cloud'])
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('names exactly the ways that work from here', () => {
    const c = component()
    const e = { ...entry(null), host: '192.168.1.20' }
    const unlinked = { ...e, cloud: undefined, linkedTo: 'none' } as DirectoryEntry
    const row = { printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'], access: 'locked' as const }
    const before = nearbyState.support
    try {
      nearbyState.support = 'unsupported'
      expect(action(c, unlinked)).toMatchObject({
        disabled: true,
        hint: 'Link it to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer.'
      })
      expect(action(c, e).hint).toBe('Needs its secure address. Use the cloud')
      const offline = { ...e, cloud: { ...e.cloud!, online: false } }
      const noLink = 'Use the Muon3D app, or open this page in Chrome on a computer.'
      expect(action(c, offline).hint).toBe(noLink)
      // Somebody else's, or a printer whose key nobody knows: linking is not offered, so it is not advised.
      expect(action(c, { ...unlinked, beside: row }).hint).toBe(noLink)
      expect(action(c, { ...unlinked, endpointId: null }).hint).toBe(noLink)
      nearbyState.support = 'supported'
      expect(action(c, unlinked).hint).toBe('Needs its secure address. Use Bluetooth')
      expect(action(c, offline).hint).toBe('Needs its secure address. Use Bluetooth')
      expect(action(c, e).hint).toBe('Needs its secure address. Use the cloud or Bluetooth')
      vi.stubGlobal('navigator', { userAgent: 'Chrome/150.0' })
      expect(action(c, unlinked)).toMatchObject({ disabled: false, hint: 'Connects on your network, in this tab' })
    } finally {
      nearbyState.support = before
      vi.unstubAllGlobals()
    }
  })

  it('picked, a secure name that does not answer for a printer beside this browser: the router blocks the name (KAN-6283)', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    const c = component()
    await methods.connectLocal.call(c, entry(NAME))
    expect(c.routeProblem?.line).toBe("Your network's router may be blocking the printer's secure address (DNS rebinding protection).")
    expect(c.routeProblem?.detail).toMatch(/allow muonlan\.net in the router's DNS rebind exceptions/)
    // KAN-14059: another try, never the printer's own address; Bluetooth only where the browser has it.
    expect(c.routeProblem?.choices).toEqual([{ id: 'retry', label: 'Try again' }, { id: 'cloud', label: 'Over the cloud' }])
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('picked, the name blocked, in a browser with Web Bluetooth: Bluetooth first, then another try', async () => {
    withBluetooth()
    discoveryState.cloud = [{ printerId: 'p1', name: 'Sloe b26d', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    const c = component()
    await methods.connectLocal.call(c, entry(NAME))
    expect(c.routeProblem?.choices.map(x => x.label)).toEqual(['Connect over Bluetooth', 'Try again', 'Over the cloud'])
  })

  it('the name blocked: the printer address is tried in place, with the browser question explained first (KAN-6283)', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['8.8.8.8', '192.168.1.20'] }]
    direct.mockImplementation(async o => {
      o.onAsking?.()
      return { ok: true, host: '192.168.1.20' }
    })
    const c = component()
    expect(await methods.connectLocal.call(c, entry(NAME))).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
    expect(direct.mock.calls[0][0]).toMatchObject({ printerId: 'p1', label: 'Boxwood' })
    // Only what the service listed is offered; the filter for private ranges is the service's own (direct-address.spec).
    expect(direct.mock.calls[0][0].addrs).toContain('192.168.1.20')
    expect(c.notice).toBeNull()
    expect(c.routeProblem).toBeNull()
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('the address attempt says what the browser is about to ask', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    let said: string | null = null
    const c = component()
    direct.mockImplementation(async o => {
      o.onAsking?.()
      said = c.notice
      return { ok: false, why: 'unreachable' }
    })
    await methods.connectLocal.call(c, entry(NAME))
    expect(said).toBe(LNA_PREPROMPT)
    expect(c.notice).toBeNull()
    expect(c.routeProblem?.choices[0].id).toBe('retry')
  })

  it('the person refuses the address attempt: the permission line, and another try is offered', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    direct.mockResolvedValue({ ok: false, why: 'blocked' })
    const c = component()
    await methods.connectLocal.call(c, entry(NAME))
    expect(c.routeProblem?.line).toMatch(/blocked access to printers on your network/)
    expect(c.routeProblem?.choices[0]).toMatchObject({ id: 'retry' })
  })

  it('Auto, the name blocked: Muon3D carries it, and the plain address only when Muon3D does not (KAN-12442)', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    direct.mockResolvedValue({ ok: true, host: '192.168.1.20' })
    const c = component()
    c.connectCloud.mockResolvedValue(true)
    expect(await methods.connectLocal.call(c, entry(NAME), false, false)).toBe(true)
    expect(direct).not.toHaveBeenCalled()
    c.connectCloud.mockResolvedValue(false)
    expect(await methods.connectLocal.call(c, entry(NAME), false, false)).toBe(true)
    expect(direct).toHaveBeenCalledOnce()
  })

  it('Auto, with the name blocked: says why, then goes on to Muon3D', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }]
    const c = component()
    await methods.connectLocal.call(c, entry(NAME), false, false)
    expect(c.notice).toMatch(/DNS rebinding protection\)\. To fix it, allow muonlan\.net/)
    expect(c.connectCloud).toHaveBeenCalledOnce()
  })

  it('Auto, on another network with Muon3D offline: its own line and no muon3d.local question', async () => {
    const c = component()
    const e = entry(NAME)
    ;(e.cloud as { online: boolean }).online = false
    await methods.connectLocal.call(c, e, false, false)
    expect(c.routeProblem?.line).toBe("This printer isn't on your network.")
    expect(c.askMuonLocal).toBe(false)
    expect(c.accountDialog).toBe(false)
  })

  it('picked, with the browser refusing local network access: the one plain line', async () => {
    inPlace.mockResolvedValue({ ok: false, why: 'blocked' })
    const c = component()
    await methods.connectLocal.call(c, entry(NAME))
    expect(c.routeProblem?.line).toBe(
      "Your browser blocked access to printers on your network. Allow 'local network access' for control.muon3d.com in the address bar, then try again."
    )
  })

  it('with only the addresses from the service (no secure name): not usable from this page, and never opens an address', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['10.42.0.1', '192.168.1.20'] }]
    const c = component()
    const e = entry(null)
    expect(action(c, e)).toMatchObject({ disabled: true })
    await methods.connectLocal.call(c, e)
    expect(nav).not.toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
  })

  it('no secure name from the service (a reset printer), on a Windows hotspot range: its address is tried in place (KAN-6743)', async () => {
    discoveryState.cloud = [{ printerId: 'p1', name: 'Boxwood', model: 'M1', linked: false, localAddrs: ['10.42.0.1', '192.168.137.178'] }]
    direct.mockResolvedValue({ ok: true, host: '192.168.137.178' })
    const c = component()
    expect(await methods.connectLocal.call(c, entry(null))).toBe(true)
    expect(inPlace).not.toHaveBeenCalled()
    expect(direct).toHaveBeenCalledOnce()
    expect(direct.mock.calls[0][0].addrs).toContain('192.168.137.178')
    expect(c.routeProblem).toBeNull()
  })

  it('a busy row keeps "Still opening" instead of the unreachable notice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const c = { ...component(), busyKey: 'cloud:other' }
    c.run = vi.fn(async () => { c.notice = 'Still opening a printer. Give it a moment.' }) as unknown as typeof c.run
    await methods.connectLocal.call(c, entry(NAME))
    expect(c.notice).toMatch(/^Still opening/)
  })

  it('a Nearby tile opens over Bluetooth, not through the relay', async () => {
    const c = { ...component(), connectOverBluetooth: vi.fn() }
    const e = { ...entry(null), health: 'nearby', nearby: { device: {} } } as unknown as DirectoryEntry
    await methods.openCloudEntry.call(c, e)
    expect(c.connectOverBluetooth).toHaveBeenCalledWith(e, e.nearby, true)
    expect(c.connectCloud).not.toHaveBeenCalled()
  })

  it('with neither: greyed out with an honest reason', () => {
    const c = component()
    expect(action(c, entry(null))).toMatchObject({ disabled: true })
  })
})

describe('By-address dialling while connected (secure-route review fix)', () => {
  const active = (): DirectoryEntry => ({ ...entry(NAME), active: 'cloud', host: '192.168.1.20' } as DirectoryEntry)
  const connected = (apiUrl: string) => ({ ...component(), $store: { state: { config: { apiUrl }, socket: { open: true, ready: true } } } })

  it('on the secure name it does not dial the address', async () => {
    const c = connected(`https://${NAME}`)
    expect(await methods.connectByAddressFor.call(c, active(), 'p1')).toEqual({ ok: false, why: 'failed' })
    expect(direct).not.toHaveBeenCalled()
  })

  it('on the cloud or relay route (also https) Connect locally still tries the address', async () => {
    const c = connected('https://relay.muon3d.com/p/p1')
    await methods.connectByAddressFor.call(c, active(), 'p1')
    expect(direct).toHaveBeenCalled()
  })
})

describe('"Try again" keeps what the person chose, and chooses nothing for them (KAN-14059)', () => {
  const BESIDE = { printerId: 'p1', name: 'Boxwood', model: 'M1', linked: true, localAddrs: ['192.168.1.20'] }

  it.each([
    ['on another network', () => {}],
    ['the router dropping the name', () => { discoveryState.cloud = [BESIDE] }],
    ['its plain address refused by the browser', () => { discoveryState.cloud = [BESIDE]; direct.mockResolvedValue({ ok: false, why: 'blocked' }) }],
    ['nothing at its plain address', () => { discoveryState.cloud = [BESIDE]; direct.mockResolvedValue({ ok: false, why: 'unreachable', tried: ['192.168.1.20'] }) }]
  ] as const)('picked "Connect locally", %s: still "lan", and nothing over the cloud', async (_when, world) => {
    world()
    const openEntry = vi.fn()
    const c = { ...component(), openEntry, connectLocal: methods.connectLocal }
    await c.connectLocal(entry(NAME))
    expect(c.routeProblem?.choices.map(x => x.id)).toContain('retry')
    await methods.onProblemChoice.call(c, 'retry')
    await vi.waitFor(() => expect(inPlace).toHaveBeenCalledTimes(2))
    expect(openEntry).not.toHaveBeenCalled()
    expect(c.connectCloud).not.toHaveBeenCalled()
    expect(routeMode('p1')).toBe('lan')
  })

  it('picked "just this once": "Try again" is this network again, and nothing is remembered', async () => {
    chooseRouteMode('p1', 'auto')
    const openEntry = vi.fn()
    const c = { ...component(), openEntry, connectLocal: methods.connectLocal }
    await c.connectLocal(entry(NAME), false, true, false)
    await methods.onProblemChoice.call(c, 'retry')
    await vi.waitFor(() => expect(inPlace).toHaveBeenCalledTimes(2))
    expect(openEntry).not.toHaveBeenCalled()
    expect(c.connectCloud).not.toHaveBeenCalled()
    expect(routeMode('p1')).toBe('auto')
  })

  it('nobody picked: "Try again" opens as the click did, and no choice is kept', async () => {
    chooseRouteMode('p1', 'auto')
    discoveryState.cloud = [BESIDE]
    const openEntry = vi.fn()
    const c = { ...component(), openEntry, connectLocal: methods.connectLocal }
    c.connectCloud.mockResolvedValue(false)
    await c.connectLocal(entry(NAME), false, false)
    expect(c.routeProblem?.choices.map(x => x.id)).toContain('retry')
    await methods.onProblemChoice.call(c, 'retry')
    expect(openEntry).toHaveBeenCalledOnce()
    expect(routeMode('p1')).toBe('auto')
  })
})
