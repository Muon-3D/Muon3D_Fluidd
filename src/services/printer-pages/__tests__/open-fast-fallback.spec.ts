/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9748: behind a router with DNS rebinding protection a printer's secure name never resolves. The next permitted
 * route starts after the name's head start, not after its probe has run out. The real printer-pages,
 * connect-in-place and direct-address run here; only the network and the two activations are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { SocketActions } from '@/api/socketActions'
import { dismissStop, emergencyStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'

const activation = vi.hoisted(() => ({ local: vi.fn(), cloud: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', async (orig) => ({
  ...(await orig<object>()),
  activateLocalPrinter: activation.local,
  activateCloudPrinter: activation.cloud
}))

const { installPrinterPages, openPrinterAt, printerPagesState, slugForInstance } = await import('..')
const inPlace = await import('@/services/muon-cloud/connect-in-place')
const direct = await import('@/services/muon-cloud/direct-address')
const { weakLine } = await import('@/services/muon-cloud/ways-in')
const { HEAD_START_MS, REMEMBERED_HEAD_START_MS } = await import('@/services/muon-cloud/secure-head-start')

const ID = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const IP = '192.168.1.20'
const PLAIN = `http://${IP}`

/** What the router does with the secure name. A number: the name answers after that many ms. */
let secure: 'refused' | 'hang' | number = 'hang'
let permission: PermissionState = 'granted'
let plainGone = false
/** ms from the start of the open to each thing the page did. */
let log: Array<[string, number]> = []
let start = 0
const note = (what: string) => log.push([what, Date.now() - start])
const at = (what: string) => log.find(([w]) => w === what)?.[1]

const network = vi.fn(async (input: string, init: RequestInit = {}) => {
  const url = new URL(input)
  if (url.hostname === NAME) {
    note('name asked')
    if (secure === 'refused') throw new TypeError('name not resolved')
    return await new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      if (typeof secure === 'number') setTimeout(() => resolve(new Response('{}')), secure)
    })
  }
  note('plain asked')
  // The printer is found at its address only, not by its .local name; `plainGone`: not at all.
  if (plainGone || url.hostname.endsWith('.local')) throw new TypeError('unreachable')
  return new Response(JSON.stringify({ result: { endpoint_id: ID } }))
})

const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }
const openers = {
  activateLocalPrinter: activation.local,
  activateCloudPrinter: activation.cloud,
  secure: {
    connectInPlace: inPlace.connectInPlace,
    permissionLine: inPlace.permissionLine,
    openFailureLine: inPlace.openFailureLine,
    connectByAddress: direct.connectByAddress,
    directFailure: direct.directFailure
  }
}

const saved = (): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl: PLAIN, socketUrl: `ws://${IP}/websocket`, active: true, endpointId: ID })

const openedBefore = () => localStorage.setItem('muonByAddress', JSON.stringify({ [ID]: IP }))

const onAccount = (online = true) => {
  cloudState.ready = true
  cloudState.printers = [{ id: ID, name: 'Newt ead9', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online, online_since: null, secure_name: NAME }] as never
}

const chrome = (major = 150, ua = `Chrome/${major}.0.0.0`) =>
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => `Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) ${ua}` })
const safari = () => chrome(0, 'Version/18.0 Safari/605.1.15')

/** Runs the open, moving the clock until it settles. */
async function open (clicked = false, forMs = 10_000) {
  start = Date.now()
  log = []
  const result = openPrinterAt(slugForInstance(saved()), clicked)
  await vi.advanceTimersByTimeAsync(forMs)
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', network)
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: permission }) } })
  chrome()
  secure = 'hang'
  permission = 'granted'
  plainGone = false
  activation.local.mockReset().mockImplementation(async (instance: InstanceConfig) => {
    localSession.instance = instance
    note(instance.apiUrl.startsWith('http:') ? 'opened plain' : 'opened secure')
    store.state.config.apiUrl = instance.apiUrl
    return true
  })
  activation.cloud.mockReset().mockImplementation(async () => {
    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = ID
    note('opened relay')
  })
  installPrinterPages(router as unknown as VueRouter, openers)
  router.currentRoute.params = {}
  store.state.config.instances = [saved()]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  cloudState.ready = true
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: true, localAddrs: [IP], secureName: NAME }]
  printerPagesState.reason = null
  printerPagesState.notOpened = null
})

afterEach(async () => {
  // Let a background asking run out.
  await vi.advanceTimersByTimeAsync(11 * 60_000)
  localSession.instance = null
  cloudState.activePrinterId = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
  discoveryState.cloud = []
  store.state.config.instances = []
  localStorage.clear()
  sessionStorage.clear()
})

describe('a secure name that never resolves, beside a plain address that answers', () => {
  it('a name that fails at once: the address is opened at once', async () => {
    secure = 'refused'
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('opened plain')).toBeLessThan(50)
  })

  it('a name that hangs: the address is opened after the head start, not after the 8 s probe', async () => {
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('name asked')).toBe(0)
    expect(at('plain asked')).toBeGreaterThanOrEqual(HEAD_START_MS)
    expect(at('opened plain')).toBeLessThan(HEAD_START_MS + 100)
    // The name is still being asked, and nothing else opens when its probe runs out.
    expect(activation.local).toHaveBeenCalledTimes(1)
  })

  it('the next load does not pay the head start again', async () => {
    openedBefore()
    await open()
    store.state.config.apiUrl = ''
    store.state.config.instances = [saved()]
    await expect(open()).resolves.toBe(true)
    expect(at('opened plain')).toBeLessThan(REMEMBERED_HEAD_START_MS + 100)
    expect(at('name asked')).toBe(0)
  })

  it('a name that works again is used again, and is forgotten as a slow one', async () => {
    openedBefore()
    await open()
    store.state.config.apiUrl = ''
    store.state.config.instances = [saved()]
    secure = 100
    await expect(open()).resolves.toBe(true)
    expect(at('opened secure')).toBeDefined()
    expect(at('plain asked')).toBeUndefined()
    expect(localStorage.getItem('muon.secureName.slow')).toBe('{}')
  })

  it('a name that answers within its head start is taken, and the address is never asked', async () => {
    secure = 500
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('opened secure')).toBeLessThan(HEAD_START_MS)
    expect(at('plain asked')).toBeUndefined()
  })

  it('a name slower than its head start still opens the printer when nothing else does', async () => {
    secure = 3000
    openedBefore()
    plainGone = true
    await expect(open()).resolves.toBe(true)
    expect(at('opened secure')).toBeGreaterThanOrEqual(3000)
    expect(at('opened plain')).toBeUndefined()
  })

  it('while the browser asks about the local network, nothing else starts before the person answers', async () => {
    permission = 'prompt'
    secure = 3000
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('plain asked')).toBeUndefined()
    expect(at('opened secure')).toBeGreaterThanOrEqual(3000)
  })

  it('a printer never opened by its address, not clicked: no plain request at all (unchanged)', async () => {
    await open(false, 30_000)
    expect(at('plain asked')).toBeUndefined()
    expect(at('opened plain')).toBeUndefined()
  })
})

describe('a printer on the account', () => {
  it('the relay starts after the head start, and no plain request is made', async () => {
    onAccount()
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('opened relay')).toBeGreaterThanOrEqual(HEAD_START_MS)
    expect(at('opened relay')).toBeLessThan(HEAD_START_MS + 100)
    expect(at('plain asked')).toBeUndefined()
  })

  it('in Safari too, in both shapes', async () => {
    safari()
    onAccount()
    await expect(open()).resolves.toBe(true)
    expect(at('opened relay')).toBeLessThan(HEAD_START_MS + 100)
    secure = 'refused'
    store.state.config.apiUrl = ''
    await expect(open()).resolves.toBe(true)
    expect(at('opened relay')).toBeLessThan(50)
    expect(at('plain asked')).toBeUndefined()
  })
})

describe('Safari, a printer on no account', () => {
  const line = "Newt ead9's secure address isn't answering in this browser. Link the printer to your Muon3D account, or open this page in Chrome on a computer."

  it('a name that never answers is a slow printer, not the router: asked twice, then the line', async () => {
    safari()
    router.currentRoute.params = { printer: slugForInstance(saved()) }
    start = Date.now()
    log = []
    const result = openPrinterAt(slugForInstance(saved()), true)
    await vi.advanceTimersByTimeAsync(16_000)
    // Still quiet: the second try is running.
    expect(printerPagesState.notOpened).toBeNull()
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(result).resolves.toBe(false)
    expect(log.filter(([what]) => what === 'name asked')).toHaveLength(2)
    expect(printerPagesState.notOpened?.line).toBe(weakLine('Newt ead9'))
    expect(printerPagesState.reason).toBe(weakLine('Newt ead9'))
    expect(activation.local).not.toHaveBeenCalled()
  })

  it('a name that fails at once: the same line at once, also after a click', async () => {
    safari()
    secure = 'refused'
    await open(true, 50)
    expect(printerPagesState.notOpened?.line).toBe(line)
    expect(activation.local).not.toHaveBeenCalled()
  })
})

describe('a fast failure and a timeout are told apart (KAN-9748)', () => {
  const failure = () => inPlace.openFailureLine({ why: 'unreachable', printerId: ID, label: 'Newt ead9', secureName: NAME })

  it('fails at once: the router line', async () => {
    secure = 'refused'
    await expect(inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })).resolves.toEqual({ ok: false, why: 'unreachable' })
    expect(inPlace.localFailure(ID, 'unreachable')).toBe('rebinding')
    expect(failure()).toContain('Secure DNS')
  })

  it('times out twice: the slow line, never the router', async () => {
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(15_000 + 10_000)
    await expect(result).resolves.toEqual({ ok: false, why: 'late' })
    expect(inPlace.localFailure(ID, 'late')).toBe('weak')
    expect(inPlace.openFailureLine({ why: 'late', printerId: ID, label: 'Newt ead9', secureName: NAME })).toBe(weakLine('Newt ead9'))
  })

  it('a slow answer on the second try opens it, and nothing is said', async () => {
    let tries = 0
    network.mockImplementationOnce(async () => {
      tries++
      await new Promise(resolve => setTimeout(resolve, 3000))
      throw new TypeError('lost')
    })
    secure = 9000
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(15_000)
    await expect(result).resolves.toEqual({ ok: true })
    expect(tries).toBe(1)
  })

  it('a click on a scan result: the slow line and Try again, or the router line', async () => {
    const slow = inPlace.openOnNetwork({ name: NAME, label: 'Newt ead9', printerId: ID })
    plainGone = true
    await vi.advanceTimersByTimeAsync(40_000)
    await expect(slow).resolves.toEqual({ opened: false, line: weakLine('Newt ead9'), ask: false, again: true })
    secure = 'refused'
    const fast = inPlace.openOnNetwork({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(fast).resolves.toMatchObject({ opened: false, line: `${inPlace.REBINDING_LINE} ${inPlace.REBINDING_FIX}` })
  })
})

describe('the emergency stop', () => {
  const page = () => ({ $store: store as never, $confirm: vi.fn() })

  beforeEach(() => {
    useStopRoutes({
      connected: () => ({ id: ID }),
      pagePrinter: () => undefined,
      ways: () => [],
      whoIsAt: async () => ({ who: 'this' as const })
    })
  })

  afterEach(() => {
    useStopRoutes(null)
    dismissStop()
    vi.restoreAllMocks()
  })

  it.each([
    ['the plain address', () => openedBefore()],
    ['the relay', () => { onAccount(); cloudState.activePrinterId = ID }]
  ])('goes out in the same tick on %s, while the secure name is still being asked', async (_route, arrange) => {
    arrange()
    await open(false, HEAD_START_MS + 100)
    if (at('opened relay') !== undefined) store.state.config.apiUrl = 'https://managed.invalid'
    const send = vi.spyOn(SocketActions, 'printerEmergencyStop').mockResolvedValue({} as never)
    Vue.$socket = { connection: { readyState: 1 }, retryNow: vi.fn(), replaceIfSilentSince: vi.fn() } as never
    const outcome = emergencyStop(page())
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10)
    await expect(outcome).resolves.toBe('stopped')
    expect(stopState.phase).toBe('stopped')
    cloudState.activePrinterId = null
  })
})

describe('the secure name against a fallback that is already open (KAN-9748)', () => {
  const router_ = /DNS rebinding|Secure DNS/
  const nothingBlamed = () => expect(`${printerPagesState.reason} ${printerPagesState.notOpened?.line}`).not.toMatch(router_)

  it.each([
    ['after 8 s', 8000, 9000],
    ['after 20 s, asked again in the background', 20_000, 60_000]
  ])('answers %s: the plain address opens first, then Control moves to the secure name', async (_shape, ms, by) => {
    secure = ms
    openedBefore()
    await open(false, by)
    expect(at('opened plain')).toBeLessThan(HEAD_START_MS + 100)
    expect(at('opened secure')).toBeGreaterThanOrEqual(ms)
    expect(activation.local).toHaveBeenCalledTimes(2)
    nothingBlamed()
  })

  it('answers after 8 s with the relay open: moves over from Muon3D', async () => {
    secure = 8000
    onAccount()
    await open(false, 9000)
    expect(at('opened relay')).toBeLessThan(HEAD_START_MS + 100)
    expect(at('opened secure')).toBeGreaterThanOrEqual(8000)
    nothingBlamed()
  })

  it('a route the person chose is not moved off', async () => {
    secure = 8000
    onAccount()
    const { chooseRouteMode } = await import('@/services/muon-cloud/route-choice')
    await open(false, 900)
    chooseRouteMode(ID, 'cloud')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(at('opened secure')).toBeUndefined()
    chooseRouteMode(ID, 'auto')
  })

  it('never answers: the fallback stays, and the router is never blamed', async () => {
    openedBefore()
    await open(false, 11 * 60_000)
    expect(activation.local).toHaveBeenCalledTimes(1)
    nothingBlamed()
  })

  it('never answers and nothing else opens: the slow line', async () => {
    plainGone = true
    openedBefore()
    router.currentRoute.params = { printer: slugForInstance(saved()) }
    await open(false, 60_000)
    expect(printerPagesState.notOpened?.line).toBe(weakLine('Newt ead9'))
    nothingBlamed()
  })

  it('fails at once, twice: the router may be named, and nothing is asked in the background', async () => {
    secure = 'refused'
    plainGone = true
    openedBefore()
    await open(false, 60_000)
    expect(printerPagesState.reason).not.toBe(weakLine('Newt ead9'))
    expect(inPlace.localFailure(ID, 'unreachable')).toBe('rebinding')
    expect(log.filter(([what]) => what === 'name asked')).toHaveLength(2)
  })

  it('a failure while the tab was out of sight is never the router', async () => {
    secure = 'refused'
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await expect(inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })).resolves.toEqual({ ok: false, why: 'late' })
    hidden.mockRestore()
  })
})
