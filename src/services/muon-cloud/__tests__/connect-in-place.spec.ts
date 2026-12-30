/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-5459: Control connects to a printer on this network in place, over its secure name, from the hosted page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HEAD_START_MS, REMEMBERED_HEAD_START_MS } from '../secure-head-start'
import store from '@/store'

const activate = vi.hoisted(() => ({
  local: vi.fn(),
  cloud: vi.fn(),
  state: { pairing: null as string | null, error: null as string | null, quietError: null as string | null }
}))
vi.mock('../activate', () => ({ activateLocalPrinter: activate.local, activateCloudPrinter: activate.cloud, activationState: activate.state }))

const ble = vi.hoisted(() => ({
  permitted: vi.fn(),
  use: vi.fn(),
  release: vi.fn(),
  reconnect: vi.fn(),
  stop: vi.fn(),
  pair: vi.fn(),
  retry: vi.fn(),
  heard: [] as unknown[]
}))
vi.mock('@/services/muon-ble/nearby', () => ({
  isPrinter: (p: { endpointId: string }, id: string) => p.endpointId === id,
  nearbyState: { get printers () { return ble.heard } },
  permittedPrinterFor: ble.permitted
}))
vi.mock('@/services/muon-ble/link', () => ({
  useBluetoothFor: ble.use, releaseBluetoothLink: ble.release, reconnectBluetooth: ble.reconnect, stopUsingBluetoothFor: ble.stop
}))
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: ble.pair }))
vi.mock('@/services/muon-ble/retry', () => ({ retryBluetooth: ble.retry }))

const { connectInPlace, moveSavedTo, openOnNetwork, probeSecureApi, secureInstance, openMuonLocal, setLeave, MUON_LOCAL_URL, LOCAL_ACCESS_BLOCKED } =
  await import('../connect-in-place')
const { cloudState } = await import('../state')
const { discoveryState } = await import('../discovery')

const NAME = 'abcdefghijklmnopqrst.muonlan.net'

const answers = () => vi.fn(async () => new Response('{"result":{}}', { status: 200 }))
const refuses = () => vi.fn(async () => { throw new TypeError('Failed to fetch') })
const permission = (state: string) => vi.stubGlobal('navigator', { permissions: { query: async () => ({ state }) } })

beforeEach(() => {
  vi.unstubAllGlobals()
  activate.local.mockReset().mockResolvedValue(true)
  activate.cloud.mockReset().mockResolvedValue(true)
  Object.assign(activate.state, { error: null, quietError: null })
  cloudState.printers = []
  sessionStorage.clear()
  ble.heard = []
  ble.permitted.mockReset().mockResolvedValue(null)
  for (const k of ['use', 'release', 'reconnect', 'stop', 'pair', 'retry'] as const) ble[k].mockReset().mockResolvedValue(undefined)
})

describe('the instance', () => {
  it('is wss://<name>/websocket and https://<name>, only for a name in our zone', () => {
    expect(secureInstance(NAME, 'Sloe', 'p1')).toMatchObject({ apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, name: 'Sloe' })
    expect(secureInstance('abcdefghijklmnopqrst.example.com', 'x')).toBeNull()
    expect(secureInstance(`${NAME}.evil.com`, 'x')).toBeNull()
    expect(secureInstance('muon-sloe-b26d.local', 'x')).toBeNull()
  })
})

describe('connecting in place', () => {
  it('a name that answers connects in place: the socket is wss://<name>/websocket and the address does not change', async () => {
    vi.stubGlobal('fetch', answers())
    const before = window.location.href
    expect(await connectInPlace({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ ok: true })
    expect(activate.local).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket` }), 'p1')
    expect(window.location.href).toBe(before)
  })

  it('opens a nearby secure name temporarily when Save was not selected', async () => {
    vi.stubGlobal('fetch', answers())
    await connectInPlace({ name: NAME, label: 'Sloe', printerId: 'p1', temporary: true })
    expect(activate.local).toHaveBeenCalledWith(expect.objectContaining({ temporary: true }), 'p1')
  })

  it('a weak automatic move whose line is not to be shown still has its second attempt', async () => {
    const line = 'Could not connect to Sloe.'
    activate.local.mockImplementationOnce(async () => {
      Object.assign(activate.state, { error: line, quietError: line })
      return false
    })
    const move = { signal: new AbortController().signal, taken: false }
    expect(await connectInPlace({ name: NAME, label: 'Sloe', printerId: 'p1', probe: Promise.resolve('reached'), move, mayTakeOver: () => true })).toEqual({ ok: true })
    expect(activate.local).toHaveBeenCalledTimes(2)
  })

  it('the probe sends no credentials, no token and no headers, and refuses redirects', async () => {
    const f = answers()
    vi.stubGlobal('fetch', f)
    expect(await probeSecureApi(NAME)).toBe('reached')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`https://${NAME}/server/info`)
    expect(init.credentials).toBe('omit')
    expect(init.redirect).toBe('error')
    expect(init.headers).toBeUndefined()
  })

  it('the probe does not declare targetAddressSpace, even from an https page (KAN-9628)', async () => {
    vi.stubGlobal('location', { ...window.location, protocol: 'https:' })
    const f = answers()
    vi.stubGlobal('fetch', f)
    expect(await probeSecureApi(NAME)).toBe('reached')
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(init).not.toHaveProperty('targetAddressSpace')
  })

  it('never dials a name outside the zone', async () => {
    const f = answers()
    vi.stubGlobal('fetch', f)
    expect(await connectInPlace({ name: 'abcdefghijklmnopqrst.example.com', label: 'x' })).toEqual({ ok: false, why: 'bad-name' })
    expect(await probeSecureApi('evil.example.com')).toBe('unreachable')
    expect(f).not.toHaveBeenCalled()
    expect(activate.local).not.toHaveBeenCalled()
  })

  it('a probe that fails opens nothing', async () => {
    vi.stubGlobal('fetch', refuses())
    expect(await connectInPlace({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ ok: false, why: 'unreachable' })
    expect(activate.local).not.toHaveBeenCalled()
  })

  it('a refused local-network permission is told apart from an unreachable printer', async () => {
    vi.stubGlobal('fetch', refuses())
    permission('denied')
    expect(await probeSecureApi(NAME)).toBe('blocked')
    expect(LOCAL_ACCESS_BLOCKED).toMatch(/blocked access to printers on your network/)
  })
})

describe('opening from a scan result or the sign-in list (Auto)', () => {
  it('connects in place first', async () => {
    vi.stubGlobal('fetch', answers())
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: true, line: null, ask: false })
    expect(activate.cloud).not.toHaveBeenCalled()
  })

  it.each(['relay', 'bluetooth'])('keeps a %s refusal on a scan result instead of falling through', async route => {
    vi.stubGlobal('fetch', refuses())
    if (route !== 'bluetooth') cloudState.printers = [{ id: 'p1', online: true } as never]
    ble.permitted.mockResolvedValue({ endpointId: 'p1', device: {} })
    activate.cloud.mockRejectedValue({ status: 403 })
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r).toMatchObject({ opened: false, ask: false, refusal: { access: { printerId: 'p1' } } })
    expect(activate.cloud).toHaveBeenCalledTimes(1)
    expect(ble.use).toHaveBeenCalledTimes(route === 'bluetooth' ? 1 : 0)
  })

  it('an anonymous 403 from the secure name is unreachable: Muon3D is tried and opens it, with no "no access" (KAN-12442)', async () => {
    // A shared Viewer on the printer's network: the printer refuses a request with no session, but their account holds it.
    const f = vi.fn(async () => new Response('{"error":"origin_not_allowed"}', { status: 403 }))
    vi.stubGlobal('fetch', f)
    cloudState.printers = [{ id: 'p1', online: true } as never]
    expect(await probeSecureApi(NAME)).toBe('answered')
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r).toMatchObject({ opened: true, ask: false })
    expect(r.refusal).toBeUndefined()
    expect(activate.local).not.toHaveBeenCalled()
    expect(activate.cloud).toHaveBeenCalledWith('p1')
  })

  it('the printer refusing to open on this network (no Muon3D session sent) still tries Muon3D, and opens', async () => {
    vi.stubGlobal('fetch', answers())
    cloudState.printers = [{ id: 'p1', online: true } as never]
    activate.local.mockRejectedValue({ status: 403 })
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r).toMatchObject({ opened: true, ask: false })
    expect(r.refusal).toBeUndefined()
    expect(activate.cloud).toHaveBeenCalledWith('p1')
  })

  it('an anonymous 403 with no other route says nothing about access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })))
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r.refusal).toBeUndefined()
    expect(r.opened).toBe(false)
    expect(activate.cloud).not.toHaveBeenCalled()
  })

  it('a refusal of the request that carried a session (Muon3D) does say no access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })))
    cloudState.printers = [{ id: 'p1', online: true } as never]
    activate.cloud.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403, body: { error: 'owner_only' } }))
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toMatchObject({ opened: false, ask: false, refusal: { access: { printerId: 'p1' } } })
  })

  it.each(['origin_not_allowed', 'claim_rejected'])('a %s answer from Muon3D is not "no access"', async code => {
    vi.stubGlobal('fetch', refuses())
    cloudState.printers = [{ id: 'p1', online: true } as never]
    activate.cloud.mockRejectedValue(Object.assign(new Error(code), { status: 403, body: { error: code, message: 'x' } }))
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r.refusal).toBeUndefined()
    expect(r.opened).toBe(false)
  })

  it('then Muon3D when the account holds it online', async () => {
    vi.stubGlobal('fetch', refuses())
    cloudState.printers = [{ id: 'p1', online: true } as never]
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r).toMatchObject({ opened: true, ask: false })
    expect(activate.cloud).toHaveBeenCalledWith('p1')
  })

  it('then asks about muon3d.local, and says the permission line when it was refused', async () => {
    vi.stubGlobal('fetch', refuses())
    permission('denied')
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: false, line: LOCAL_ACCESS_BLOCKED, ask: true })
  })

  it('a printer beside this browser whose name does not resolve: the router blocks it (KAN-6283), and the question stays', async () => {
    vi.stubGlobal('fetch', refuses())
    permission('granted')
    discoveryState.cloud = [{ printerId: 'p1', name: 'Sloe', model: 'M1', linked: true, localAddrs: ['192.168.137.178'] }]
    discoveryState.cloudChecked = true
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r.line).toMatch(/^Your network's router may be blocking the printer's secure address \(DNS rebinding protection\)\. To fix it, allow muonlan\.net/)
    expect(r.ask).toBe(true)
    discoveryState.cloud = []
  })

  it('a printer the service does not put on this network: says so, with no muon3d.local question', async () => {
    vi.stubGlobal('fetch', refuses())
    permission('granted')
    discoveryState.cloud = []
    discoveryState.cloudChecked = true
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: false, line: "This printer isn't on your network.", ask: false })
    discoveryState.cloudChecked = false
  })
})

describe('Bluetooth between the relay and the question (KAN-5715)', () => {
  const heard = { device: { id: 'd1' }, endpointId: 'p1', display: 'Sloe', localName: 'sloe', heardAt: Date.now() }

  it('this network failing and Muon3D failing, a printer detected nearby opens over Bluetooth, with no question', async () => {
    vi.stubGlobal('fetch', refuses())
    cloudState.printers = [{ id: 'p1', online: true } as never]
    activate.cloud.mockRejectedValueOnce(new Error('relay down')).mockResolvedValue(true)
    ble.heard = [heard]
    const r = await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(r).toEqual({ opened: true, line: null, ask: false })
    expect(ble.use).toHaveBeenCalledWith('p1', heard.device)
    expect(activate.cloud).toHaveBeenCalledTimes(2)
  })

  it('a device this browser may already use counts as detected', async () => {
    vi.stubGlobal('fetch', refuses())
    ble.permitted.mockResolvedValue(heard)
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: true, line: null, ask: false })
  })

  it('signed out (no relay): this network, then Bluetooth, then the question', async () => {
    vi.stubGlobal('fetch', refuses())
    ble.heard = [heard]
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toMatchObject({ opened: true, ask: false })
    expect(activate.cloud).toHaveBeenCalledTimes(1)
  })

  it('not detected nearby: asks, as before, and the chooser is never opened', async () => {
    vi.stubGlobal('fetch', refuses())
    ble.heard = [{ ...heard, heardAt: Date.now() - 60_000 }]
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: false, line: expect.stringContaining('use the Muon3D app'), ask: true })
    expect(ble.use).not.toHaveBeenCalled()
    expect(activate.cloud).not.toHaveBeenCalled()
  })

  it('Bluetooth failing leaves no held route and falls to the question', async () => {
    vi.stubGlobal('fetch', refuses())
    ble.heard = [heard]
    activate.cloud.mockRejectedValue(new Error('no link'))
    expect(await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })).toEqual({ opened: false, line: expect.stringContaining('use the Muon3D app'), ask: true })
    expect(ble.stop).toHaveBeenCalledWith('p1')
  })

  it('this network answering never tries Bluetooth', async () => {
    vi.stubGlobal('fetch', answers())
    ble.heard = [heard]
    await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(ble.permitted).not.toHaveBeenCalled()
    expect(ble.use).not.toHaveBeenCalled()
  })

  it('never navigates to the printer', async () => {
    vi.stubGlobal('fetch', refuses())
    ble.heard = [heard]
    const before = window.location.href
    await openOnNetwork({ name: NAME, label: 'Sloe', printerId: 'p1' })
    expect(window.location.href).toBe(before)
  })
})

describe('muon3d.local', () => {
  it('is the only address the tab is sent to, and only when asked for', () => {
    const go = vi.fn()
    setLeave(go)
    expect(go).not.toHaveBeenCalled()
    openMuonLocal()
    expect(go).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith(MUON_LOCAL_URL)
    expect(MUON_LOCAL_URL).toBe('http://muon3d.local/')
  })
})

describe('connecting in place stops when its page went stale (KAN-9478)', () => {
  it('another open during the probe: nothing is activated', async () => {
    let current = true
    vi.stubGlobal('fetch', vi.fn(async () => { current = false; return new Response('{"result":{}}', { status: 200 }) }))
    expect(await connectInPlace({ name: NAME, label: 'Newt', printerId: 'p1', isCurrent: () => current })).toEqual({ ok: false, why: 'stale' })
    expect(activate.local).not.toHaveBeenCalled()
  })

  it('openOnNetwork: another open during the probe means nothing is activated and nothing is said', async () => {
    const { noteOpenStarted } = await import('@/services/printer-pages/generation')
    vi.stubGlobal('fetch', vi.fn(async () => { noteOpenStarted(); return new Response('{"result":{}}', { status: 200 }) }))
    expect(await openOnNetwork({ name: NAME, label: 'Newt', printerId: 'p1' })).toEqual({ opened: false, line: null, ask: false })
    expect(activate.local).not.toHaveBeenCalled()
    expect(activate.cloud).not.toHaveBeenCalled()
  })

  it('still current after the probe: activated', async () => {
    vi.stubGlobal('fetch', answers())
    expect(await connectInPlace({ name: NAME, label: 'Newt', printerId: 'p1', isCurrent: () => true })).toEqual({ ok: true })
    expect(activate.local).toHaveBeenCalledTimes(1)
  })
})

describe('moveSavedTo (KAN-9478)', () => {
  const PRINTER = 'ead9ead9'.repeat(8)
  const secure = { name: 'Newt ead9', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: false }
  const saved = (name: string) => ({ name, apiUrl: 'http://192.168.137.101', socketUrl: 'ws://192.168.137.101/websocket', active: false })
  const near = { printerId: PRINTER, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.101'], secureName: NAME }

  afterEach(() => {
    vi.restoreAllMocks()
    store.state.config.instances = []
    discoveryState.cloud = []
  })

  it('moves an old entry with no EndpointId held at an address the service lists for this printer', async () => {
    const dispatch = vi.spyOn(store, 'dispatch').mockResolvedValue(undefined)
    discoveryState.cloud = [near]
    store.state.config.instances = [saved('Newt')]
    moveSavedTo(secure, PRINTER)
    expect(dispatch).toHaveBeenCalledWith('config/relocateInstance', expect.objectContaining({ apiUrl: 'http://192.168.137.101' }))
  })

  it('leaves an old entry saved under no name of its own but for its stop: the person is asked which printer it is (KAN-13412)', async () => {
    const dispatch = vi.spyOn(store, 'dispatch').mockResolvedValue(undefined)
    discoveryState.cloud = [near]
    store.state.config.instances = [saved('Muon3D')]
    moveSavedTo(secure, PRINTER)
    expect(dispatch.mock.calls).toEqual([['config/relocateInstance', { apiUrl: 'http://192.168.137.101', sameAs: '', entry: expect.anything(), changes: { stopId: PRINTER } }]])
  })

  it.each([['a name somebody may have typed', undefined, true, undefined], ['its own network name', 'muon-newt-ead9.local', undefined, true]])('not settled by %s: a guess for its stop, or its own (KAN-13412)', (_, mdnsHost, guess, own) => {
    const dispatch = vi.spyOn(store, 'dispatch').mockResolvedValue(undefined)
    const old = { ...saved('Newt · EAD9'), mdnsHost }
    // Another printer goes by the same name and serial, so neither takes the entry.
    store.state.config.instances = [old, { ...saved('Newt · EAD9'), apiUrl: 'http://192.0.2.9', endpointId: 'ead90000'.repeat(8) }]
    moveSavedTo({ ...secure, mdnsHost: 'muon-newt-ead9.local' }, PRINTER)
    expect(dispatch.mock.calls).toEqual([['config/relocateInstance', { apiUrl: old.apiUrl, sameAs: '', entry: expect.anything(), changes: { stopId: PRINTER, stopGuess: guess, stopOwn: own } }]])
  })

  it('refuses an entry whose real name contradicts the nearby printer (the address was handed to another one)', async () => {
    const dispatch = vi.spyOn(store, 'dispatch').mockResolvedValue(undefined)
    discoveryState.cloud = [near]
    store.state.config.instances = [saved('Cutter 1a2b')]
    moveSavedTo(secure, PRINTER)
    expect(dispatch).not.toHaveBeenCalled()
  })
})

// KAN-14835: a vanished address holds the relay up for the name's head start, once in full and then for a quarter of a second.
it('KAN-14835: an online Auto route starts after the head start of a silent name, sooner the second time', async () => {
  vi.useFakeTimers()
  try {
    const pending = vi.fn(() => new Promise<Response>(() => {}))
    vi.stubGlobal('fetch', pending)
    cloudState.printers = [{ id: 'p1', online: true } as never]
    for (const wait of [HEAD_START_MS, REMEMBERED_HEAD_START_MS]) {
      activate.cloud.mockClear()
      const opened = openOnNetwork({ name: NAME, label: 'M1', printerId: 'p1' })
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(activate.cloud).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(activate.cloud).toHaveBeenCalledTimes(1)
      expect(activate.cloud).toHaveBeenCalledWith('p1')
      expect(await opened).toMatchObject({ opened: true, line: null })
    }
  } finally { vi.useRealTimers() }
})

// KAN-14835: only the signed-in console receives the request. No network data goes with it.
it('KAN-14835: the address check is a bodyless POST scoped to one printer', async () => {
  const { cloudApi } = await import('../api')
  const send = vi.fn<[string, RequestInit], Promise<Response>>().mockResolvedValue(Response.json({ result: 'asked' }))
  vi.stubGlobal('fetch', send)
  expect(await cloudApi.addressCheck('p/1')).toEqual({ result: 'asked' })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toMatch(/\/v1\/printers\/p%2F1\/address-check$/)
  expect(send.mock.calls[0][1]).toMatchObject({ method: 'POST', body: undefined })
})
