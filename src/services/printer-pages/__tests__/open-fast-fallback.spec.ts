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
/** A press of the stop still running, as switch-busy.ts asks it. */
const stop = vi.hoisted(() => ({ running: false }))
vi.mock('@/services/control/stop-running', async (orig) => ({
  ...(await orig<object>()),
  stopRunning: () => stop.running
}))
vi.mock('@/services/muon-cloud/activate', async (orig) => ({
  ...(await orig<object>()),
  activateLocalPrinter: activation.local,
  activateCloudPrinter: activation.cloud
}))

const { installPrinterPages, noteOpenStarted, openPrinterAt, printerPagesState, slugForInstance } = await import('..')
const inPlace = await import('@/services/muon-cloud/connect-in-place')
const direct = await import('@/services/muon-cloud/direct-address')
const { weakLine, stillTryingLine } = await import('@/services/muon-cloud/ways-in')
const { HEAD_START_MS, stopAsking } = await import('@/services/muon-cloud/secure-head-start')
const { BACKGROUND_PAUSE_MS, TRY_GAP_MS } = inPlace
const { beginOpen, endOpen } = await import('@/services/muon-cloud/route-choice')
const { allowPlain, forgetPlainMemory, takePress } = await import('@/services/muon-cloud/plain-choice')
const { PAGE_AFTER_MS } = await import('@/services/muon-cloud/secure-tries')

const ID = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const IP = '192.168.1.20'
const PLAIN = `http://${IP}`

/** What the router does with the secure name. A number: the name answers after that many ms. */
let secure: 'refused' | 'hang' | 'error page' | number = 'hang'
let permission: PermissionState = 'granted'
let plainGone = false
/** ms from the start of the open to each thing the page did. */
let log: Array<[string, number]> = []
let start = 0
const note = (what: string) => log.push([what, Date.now() - start])
const at = (what: string) => log.find(([w]) => w === what)?.[1]

const answer = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const url = new URL(input)
  if (url.hostname === NAME) {
    // The no-cors ask is only "did anything answer at all"; it is not counted as a try.
    if (init.mode !== 'no-cors') note('name asked')
    if (secure === 'error page') {
      if (init.mode === 'no-cors') return { type: 'opaque', status: 0 } as Response
      throw new TypeError('blocked by CORS')
    }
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
}
const network = vi.fn(answer)

const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }
const openers = {
  activateLocalPrinter: activation.local,
  activateCloudPrinter: activation.cloud,
  secure: {
    connectInPlace: inPlace.connectInPlace,
    permissionLine: inPlace.permissionLine,
    openFailureLine: inPlace.openFailureLine,
    connectByAddress: direct.connectByAddress,
    answersPlain: direct.answersPlain,
    directFailure: direct.directFailure
  }
}

const saved = (): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl: PLAIN, socketUrl: `ws://${IP}/websocket`, active: true, endpointId: ID })

/** The person pressed "Connect anyway" for it a short while ago, in this tab (KAN-13413). */
const openedBefore = () => { allowPlain(ID); takePress(ID) }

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
  stopAsking()
  forgetPlainMemory()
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
    expect(at('opened plain')).toBeLessThan(TRY_GAP_MS + 100)
  })

  it('a name that hangs: the address is opened after the name had its five seconds, not after the 8 s probe', async () => {
    openedBefore()
    await expect(open()).resolves.toBe(true)
    expect(at('name asked')).toBe(0)
    expect(at('plain asked')).toBeGreaterThanOrEqual(PAGE_AFTER_MS)
    expect(at('opened plain')).toBeLessThan(PAGE_AFTER_MS + 100)
    // The name is still being asked, and nothing else opens when its probe runs out.
    expect(activation.local).toHaveBeenCalledTimes(1)
  })

  it('the next load gives the name its five seconds again: a reload is not a reason to go plain sooner (KAN-13413)', async () => {
    openedBefore()
    await open()
    store.state.config.apiUrl = ''
    store.state.config.instances = [saved()]
    await expect(open()).resolves.toBe(true)
    expect(at('opened plain')).toBeGreaterThanOrEqual(PAGE_AFTER_MS)
    expect(at('opened plain')).toBeLessThan(PAGE_AFTER_MS + 100)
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

  it('a printer with no choice made: nothing plain is opened; its page asks who is there, once it shows (KAN-13413)', async () => {
    await open(false, 30_000)
    expect(at('plain asked')).toBeGreaterThanOrEqual(PAGE_AFTER_MS)
    expect(printerPagesState.notOpened?.plain?.reach).toBe('yes')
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

  // KAN-14760: "for somebody whose printers all answer, as on live". With the relay first, every linked printer in the same room
  // was opened over the internet, and in Safari and Firefox stayed there: Auto makes no trial beside a working way in them.
  it.each([0, 50, 600])('KAN-14760: a name that answers after %i ms opens the printer here, however ready the relay is', async ms => {
    secure = ms
    onAccount()
    await expect(open()).resolves.toBe(true)
    expect(at('opened secure')).toBeLessThan(HEAD_START_MS)
    expect(at('opened relay')).toBeUndefined()
  })

  it('in Safari too, in both shapes', async () => {
    safari()
    onAccount()
    await expect(open()).resolves.toBe(true)
    expect(at('opened relay')).toBeLessThan(HEAD_START_MS + 100)
    secure = 'refused'
    store.state.config.apiUrl = ''
    await expect(open()).resolves.toBe(true)
    expect(at('opened relay')).toBeLessThan(TRY_GAP_MS + 100)
    expect(at('plain asked')).toBeUndefined()
  })
})

describe('Safari, a printer on no account', () => {
  const line = "Newt ead9's secure address isn't answering in this browser. Try again, link the printer to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer."

  it('a name that never answers is a slow printer, not the router: asked twice, then the line', async () => {
    safari()
    router.currentRoute.params = { printer: slugForInstance(saved()) }
    start = Date.now()
    log = []
    const result = openPrinterAt(slugForInstance(saved()), true)
    await vi.advanceTimersByTimeAsync(16_000)
    // The second try is running: it says it is still at it.
    expect(printerPagesState.notOpened?.line).toBe(stillTryingLine('Newt ead9'))
    await vi.advanceTimersByTimeAsync(11_000)
    await expect(result).resolves.toBe(false)
    expect(log.filter(([what]) => what === 'name asked')).toHaveLength(2)
    expect(printerPagesState.notOpened?.line).toContain(weakLine('Newt ead9'))
    expect(printerPagesState.reason).toBe(weakLine('Newt ead9'))
    expect(activation.local).not.toHaveBeenCalled()
  })

  it('KAN-14060: an engine that answers "not asked yet" for the local network is told the same of a slow name', async () => {
    safari()
    // The name is then waited for to its end, with no head start.
    permission = 'prompt'
    router.currentRoute.params = { printer: slugForInstance(saved()) }
    start = Date.now()
    const result = openPrinterAt(slugForInstance(saved()), true)
    await vi.advanceTimersByTimeAsync(27_000)
    await expect(result).resolves.toBe(false)
    expect(printerPagesState.notOpened?.line).toContain(weakLine('Newt ead9'))
    // Slow by time alone: the other ways are said with it, and muon3d.local is asked about last.
    expect(printerPagesState.notOpened?.line).toContain('use the Muon3D app')
    expect(printerPagesState.notOpened).toMatchObject({ link: ID, muonLocal: true })
  })

  it('a name that fails at once: the same line at once, also after a click', async () => {
    safari()
    secure = 'refused'
    await open(true, 1100)
    expect(printerPagesState.notOpened?.line).toBe(line)
    expect(printerPagesState.notOpened?.muonLocal).toBe(true)
    expect(activation.local).not.toHaveBeenCalled()
  })
})

describe('a fast failure and a timeout are told apart (KAN-9748)', () => {
  const failure = () => inPlace.openFailureLine({ why: 'unreachable', printerId: ID, label: 'Newt ead9', secureName: NAME })

  it('fails at once: the router line', async () => {
    secure = 'refused'
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(1100)
    await expect(result).resolves.toEqual({ ok: false, why: 'unreachable' })
    expect(inPlace.localFailure(ID, 'unreachable')).toBe('rebinding')
    expect(failure()).toContain('Secure DNS')
  })

  it('times out twice: the slow line, never the router', async () => {
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(15_000 + 1000 + 10_000)
    await expect(result).resolves.toEqual({ ok: false, why: 'late' })
    expect(inPlace.localFailure(ID, 'late')).toBe('weak')
    expect(inPlace.openFailureLine({ why: 'late', printerId: ID, label: 'Newt ead9', secureName: NAME })).toBe(weakLine('Newt ead9'))
  })

  it('a slow answer on the second try opens it, and nothing is said', async () => {
    let tries = 0
    const lost = async () => {
      tries++
      await new Promise(resolve => setTimeout(resolve, 3000))
      throw new TypeError('lost')
    }
    network.mockImplementationOnce(lost)
    secure = 9000
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(15_000)
    await expect(result).resolves.toEqual({ ok: true })
    expect(tries).toBe(1)
  })

  it('a click on a scan result goes to the page of the printer, where the reason is', async () => {
    const slow = inPlace.openOnNetwork({ name: NAME, label: 'Newt ead9', printerId: ID })
    plainGone = true
    await vi.advanceTimersByTimeAsync(40_000)
    // Only the way without encryption is left: its page says why and asks (KAN-13413).
    await expect(slow).resolves.toEqual({ opened: false, line: null, ask: false, page: true })
    secure = 'refused'
    const fast = inPlace.openOnNetwork({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(fast).resolves.toMatchObject({ opened: false, page: true })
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
    await open(false, PAGE_AFTER_MS + 100)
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

  /** The name's first answer takes `ms`; the ones after it are quick. */
  const slowThenQuick = async (ms: number) => {
    secure = ms
    await open(false, PAGE_AFTER_MS + 200)
    secure = 300
    await vi.advanceTimersByTimeAsync(ms + 4 * BACKGROUND_PAUSE_MS)
  }

  it.each([8000, 12_000])('answers after %d ms and then quickly: the plain address opens first, then Control moves over', async ms => {
    openedBefore()
    await slowThenQuick(ms)
    expect(at('opened plain')).toBeLessThan(PAGE_AFTER_MS + 100)
    expect(at('opened secure')).toBeGreaterThanOrEqual(ms)
    expect(activation.local).toHaveBeenCalledTimes(2)
    nothingBlamed()
  })

  it('the same from the relay', async () => {
    onAccount()
    await slowThenQuick(8000)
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
    expect(printerPagesState.notOpened?.line).toContain(weakLine('Newt ead9'))
    nothingBlamed()
  })

  it('fails at once, twice: the router may be named, and nothing is asked in the background', async () => {
    secure = 'refused'
    plainGone = true
    openedBefore()
    // Before the page's own next look at the service's list, which nothing answers here.
    await open(false, 9000)
    expect(printerPagesState.reason).not.toBe(weakLine('Newt ead9'))
    expect(inPlace.localFailure(ID, 'unreachable')).toBe('rebinding')
    expect(log.filter(([what]) => what === 'name asked')).toHaveLength(2)
  })

  it('a failure while the tab was out of sight is never the router', async () => {
    secure = 'refused'
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(1100)
    await expect(result).resolves.toEqual({ ok: false, why: 'late' })
    hidden.mockRestore()
  })
})

describe('the review of the switch-over (KAN-9748)', () => {
  const B = 'https://managed.other'
  const relayUp = async () => {
    onAccount()
    await open(false, 900)
    expect(at('opened relay')).toBeDefined()
  }
  /** The person opens another printer. */
  const openOther = () => {
    noteOpenStarted()
    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = 'b'.repeat(64)
  }
  const securely = () => activation.local.mock.calls.filter(([i]) => i.apiUrl.startsWith('https:'))

  it('1: an open begun meanwhile is not cancelled by the name answering', async () => {
    secure = 3000
    await relayUp()
    beginOpen()
    await vi.advanceTimersByTimeAsync(10_000)
    openOther()
    endOpen()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(securely()).toHaveLength(0)
    expect(cloudState.activePrinterId).toBe('b'.repeat(64))
  })

  it('1: a switch that fails does not reopen this printer over the one opened since', async () => {
    secure = 900
    activation.local.mockImplementation(async () => {
      openOther()
      return false
    })
    await relayUp()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(activation.local).toHaveBeenCalled()
    expect(activation.cloud).toHaveBeenCalledTimes(1)
    expect(store.state.config.apiUrl).not.toBe(B)
  })

  it('2: a name too slow to load on never takes a working route down', async () => {
    secure = 8000
    openedBefore()
    await open(false, 5 * 60_000)
    expect(at('opened plain')).toBeDefined()
    expect(securely()).toHaveLength(0)
  })

  it('2: two quick answers in a row are needed to leave it', async () => {
    secure = 8000
    openedBefore()
    await open(false, 9000)
    secure = 300
    await vi.advanceTimersByTimeAsync(BACKGROUND_PAUSE_MS + 400)
    expect(securely()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(3 * BACKGROUND_PAUSE_MS)
    expect(securely()).toHaveLength(1)
  })

  it.each([1200, 2000, 2800])('3: a name answering at %d ms while the relay is still opening waits for it, and loads once', async ms => {
    secure = ms
    onAccount()
    activation.cloud.mockImplementation(async () => {
      note('relay opening')
      await new Promise(resolve => setTimeout(resolve, 3000))
      store.state.config.apiUrl = MANAGED_API_URL
      cloudState.activePrinterId = ID
      note('opened relay')
    })
    start = Date.now()
    log = []
    openPrinterAt(slugForInstance(saved())).catch(() => {})
    await vi.advanceTimersByTimeAsync(750)
    // This answer is on its way at `ms`; the ones after it are quick.
    secure = 300
    await vi.advanceTimersByTimeAsync(30_000)
    expect(activation.cloud).toHaveBeenCalledTimes(1)
    expect(securely()).toHaveLength(1)
    expect(at('opened secure')).toBeGreaterThan(at('opened relay')!)
  })

  it.each([
    ['a print start', () => { Vue.$socket = { requests: [{ method: 'printer.print.start' }] } as never }],
    ['a console command', () => { Vue.$socket = { requests: [{ method: 'printer.gcode.script' }] } as never }],
    ['a stop still being tried', () => { stop.running = true }],
    ['a print start over HTTP', () => { store.commit('wait/setAddWait', 'printStart') }]
  ])('8: no switch under %s', async (_what, arrange) => {
    secure = 1200
    arrange()
    await relayUp()
    secure = 300
    await vi.advanceTimersByTimeAsync(60_000)
    expect(securely()).toHaveLength(0)
    Vue.$socket = undefined as never
    stop.running = false
    store.commit('wait/setRemoveWait', 'printStart')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(securely()).toHaveLength(1)
  })

  it.each([
    ['removed', () => stopAsking(ID)],
    ['signed out of', () => stopAsking()],
    ['no longer open', () => openOther()]
  ])('9: the asking ends when the printer is %s', async (_what, end) => {
    await relayUp()
    await vi.advanceTimersByTimeAsync(60_000)
    end()
    await vi.advanceTimersByTimeAsync(60_000)
    const asked = log.filter(([w]) => w === 'name asked').length
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(log.filter(([w]) => w === 'name asked')).toHaveLength(asked)
  })

  it('10: a failed switch goes back to the plain address only for the same printer', async () => {
    secure = 6000
    openedBefore()
    await open(false, PAGE_AFTER_MS + 200)
    expect(at('opened plain')).toBeDefined()
    secure = 300
    // Another printer takes the address as the move fails.
    activation.local.mockImplementation(async () => {
      network.mockImplementation(async (input: string, init: RequestInit = {}) =>
        new URL(input).hostname === NAME ? answer(input, init) : new Response(JSON.stringify({ result: { endpoint_id: 'f'.repeat(64) } })))
      return false
    })
    const before = activation.local.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(activation.local.mock.calls.slice(before).filter(([i]) => i.apiUrl.startsWith('http:'))).toHaveLength(0)
    network.mockImplementation(answer)
  })

  it('5: any HTTP answer means the name resolves, so the router is not blamed', async () => {
    secure = 'error page'
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(TRY_GAP_MS + 100)
    await expect(result).resolves.toEqual({ ok: false, why: 'answered' })
    expect(inPlace.localFailure(ID, 'answered')).toBe('other')
  })

  it('5: with the device offline nothing is blamed; and the second try waits a second', async () => {
    secure = 'refused'
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID })
    start = Date.now()
    log = []
    await vi.advanceTimersByTimeAsync(2000)
    await result
    expect(at('name asked')).toBe(TRY_GAP_MS)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    expect(inPlace.localFailure(ID, 'unreachable')).toBe('other')
    expect(inPlace.localFailure(ID, 'late')).toBe('other')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  it('6: the Secure DNS sentence is for Chrome and Edge on a computer only', () => {
    expect(inPlace.cantFindLine('Newt', NAME)).toContain('Secure DNS')
    for (const ua of ['Version/18.0 Safari/605.1.15', 'CriOS/150.0 Mobile Safari', 'EdgiOS/150 Mobile Safari', 'Chrome/150.0.0.0 Mobile Safari (Android)']) {
      chrome(0, ua)
      expect(inPlace.cantFindLine('Newt', NAME)).toBe("This browser can't reach Newt at its secure address. The router may be blocking it, or the printer's certificate may have expired.")
    }
  })

  it('7: says it is still trying from the end of the head start, with a way to link', async () => {
    router.currentRoute.params = { printer: slugForInstance(saved()) }
    plainGone = true
    openedBefore()
    start = Date.now()
    log = []
    const result = openPrinterAt(slugForInstance(saved()))
    await vi.advanceTimersByTimeAsync(HEAD_START_MS + 100)
    expect(printerPagesState.notOpened).toMatchObject({ line: stillTryingLine('Newt ead9'), trying: true, link: ID })
    // The line stays while the name is still waited for.
    await vi.advanceTimersByTimeAsync(5000)
    expect(printerPagesState.reason).toBe(stillTryingLine('Newt ead9'))
    await vi.advanceTimersByTimeAsync(30_000)
    await result
    expect(printerPagesState.notOpened?.line).toContain(weakLine('Newt ead9'))
  })
})

describe('the second review (KAN-9748)', () => {
  const entries = async () => {
    const { default: Mixin } = await import('@/mixins/printer-entries')
    return (Mixin as unknown as { options: { methods: Record<string, (...a: unknown[]) => Promise<unknown>> } }).options.methods
  }

  it.each([[8000, 0], [300, 1]])('2: the banner’s own move, over an open session, with a name answering in %d ms: moves %d times', async (ms, moves) => {
    secure = ms
    const run = vi.fn(async () => true)
    const vm = { $store: { state: { socket: { open: true } } }, run, refusedKey: null }
    const result = (await entries()).connectLocalInPlaceAuto.call(vm, { key: 'k', name: 'Newt', endpointId: ID, cloud: null }, NAME)
    await vi.advanceTimersByTimeAsync(10_000)
    await result
    expect(run).toHaveBeenCalledTimes(moves)
  })

  it('3: a first try that fails at once and a second that hangs hold the next route a second, not ten', async () => {
    network.mockImplementationOnce(async () => { throw new TypeError('name not resolved') })
      .mockImplementationOnce(async () => { throw new TypeError('name not resolved') })
    const result = inPlace.connectInPlace({ name: NAME, label: 'Newt ead9', printerId: ID, headStart: true })
    let answer: unknown
    result.then(value => { answer = value })
    await vi.advanceTimersByTimeAsync(HEAD_START_MS + TRY_GAP_MS + 50)
    expect(answer).toMatchObject({ ok: false, why: 'slow' })
  })

  it('with the device offline, a scan click still leads to the address, by its page', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    secure = 'refused'
    const result = inPlace.openOnNetwork({ name: NAME, label: 'Newt ead9', printerId: ID })
    await vi.advanceTimersByTimeAsync(5000)
    await expect(result).resolves.toMatchObject({ opened: false, page: true })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })
})
