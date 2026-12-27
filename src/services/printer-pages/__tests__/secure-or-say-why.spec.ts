/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13413: every printer opens securely, or its page says why not and asks. Nothing without encryption before "Connect
 * anyway", and an emergency stop pressed on that page goes to exactly that printer at once, in every state of the page.
 * Only the network, the two openers and the browser's permission are stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import { mount, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import Vuetify from 'vuetify'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import i18n from '@/plugins/i18n'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const opened = vi.hoisted(() => ({ lan: vi.fn(), sockets: [] as string[] }))
vi.mock('@/services/muon-cloud/activate', async (orig) => {
  const { plainBarred } = await import('@/services/muon-cloud/wt-route')
  const { hostName, plainKey } = await import('@/services/muon-cloud/plain-choice')
  return {
    ...(await orig<object>()),
    activateWebTransportPrinter: opened.lan,
    // As the real one: the last gate, then the socket.
    activateLocalPrinter: vi.fn(async (i: { apiUrl: string, socketUrl: string, endpointId?: string }, id?: string | null) => {
      if (i.apiUrl.startsWith('http:') && await plainBarred(plainKey(id ?? i.endpointId, hostName(i.apiUrl)), hostName(i.apiUrl))) return false
      opened.sockets.push(i.socketUrl)
      return true
    })
  }
})
vi.mock('@/services/muon-cloud/iroh', async (orig) => ({
  ...(await orig<object>()),
  webTransportAvailable: vi.fn(async () => true),
  dialWebTransport: vi.fn(async () => {
    net.dialled?.()
    if (!net.wt) throw new Error('wt: closed')
    return { closed: false, close: vi.fn(), openWebSocket: vi.fn(), fetch: vi.fn(async (path: string) => { if (path.includes('emergency_stop')) net.stops.push('wt'); return new Response('{"result":"ok"}') }) }
  })
}))
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }))
vi.mock('@/router', () => ({ default: { currentRoute: route } }))

const net = vi.hoisted(() => ({
  permission: 'granted' as string,
  /** The secure name: hidden by the router, silent, or answering. */
  name: 'hidden' as 'hidden' | 'silent' | 'answers',
  /** How long an answering name takes, ms. */
  nameMs: 0,
  /** Whether its WebTransport way answers. */
  wt: false,
  /** Who is at each plain address. */
  at: {} as Record<string, string>,
  service: true,
  rows: [] as unknown[],
  stops: [] as string[],
  asks: [] as string[],
  /** Runs when the way without the name is dialled. */
  dialled: null as null | (() => void),
  release: null as null | (() => void)
}))

const { default: store } = await import('@/store')
const { cloudApi } = await import('@/services/muon-cloud/api')
const { cloudState } = await import('@/services/muon-cloud/state')
const { refreshCloudNearby } = await import('@/services/muon-cloud/discovery')
const { connectInPlace, openFailureLine, permissionLine } = await import('@/services/muon-cloud/connect-in-place')
const { answersPlain, connectByAddress, directFailure } = await import('@/services/muon-cloud/direct-address')
const { activateLocalPrinter } = await import('@/services/muon-cloud/activate')
const { forgetLanMemory } = await import('@/services/muon-cloud/wt-route')
const { forgetEveryPlain, PLAIN_FOR_MS, plainChosen } = await import('@/services/muon-cloud/plain-choice')
const { stopAsking } = await import('@/services/muon-cloud/secure-head-start')
const { whyNotSecure } = await import('@/services/muon-cloud/why-not-secure')
const { openPrinter, sendStop, useStopRoutes } = await import('@/services/control/emergency-stop')
const { stopRoutes } = await import('@/services/control/stop-ways')
const { guardedStart } = await import('@/services/print-start/guard')
const { installPrinterPages, noteOpenStarted, openPrinterAt, plainHostsOnPage, printerPagesState, slugForInstance } = await import('..')
const { default: AppBar } = await import('@/components/layout/AppBar.vue')
const { default: HeaderStop } = await import('@/components/layout/HeaderStop.vue')
const { default: PrinterOpening } = await import('@/components/muon-cloud/PrinterOpening.vue')
const { default: TileActions } = await import('@/components/printers/TileActions.vue')
const { discoveryState } = await import('@/services/muon-cloud/discovery')
const { MANAGED_API_URL } = await import('@/services/muon-cloud/origin')
const { pageWaitsFor } = await import('@/router/printerSlugSource')

Vue.use(Vuetify)

const NAME = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.2.7'
const SLUG = 'maple-e5ca'
const ID = 'a1'.repeat(32)
const WS = `ws://${IP}/websocket`
const HASH = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
const row = (over: object = {}) => ({ printer_id: ID, name: 'Maple e5ca', model: 'M1', linked: false, access: 'open', local_addrs: [IP], secure_name: NAME, wt: null, ...over })
const activateCloudPrinter = vi.fn()
const cancelActivation = vi.fn()
const afterEachRoute = vi.fn()

const plain = () => printerPagesState.notOpened?.plain
const page = (slug = SLUG) => { route.params = { printer: slug } }
/** The stop as the header's button presses it, on the page that shows. */
const press = () => sendStop(openPrinter(store as never))
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * The waits here are seconds long, so the clock is simulated (KAN-14368). It moves by itself, a small step for each turn
 * of the real event loop, so that everything already under way gets its turn before more time passes.
 */
const realTurn = globalThis.setImmediate
const clock = { ticking: false }
let ticked: Promise<void> = Promise.resolve()
const startClock = () => {
  vi.useFakeTimers()
  clock.ticking = true
  ticked = (async () => {
    while (clock.ticking) {
      await new Promise(resolve => realTurn(resolve))
      if (clock.ticking) await vi.advanceTimersByTimeAsync(10)
    }
  })()
}
const stopClock = async () => {
  clock.ticking = false
  await ticked
}
/** For a case that moves the clock itself. */
const clockByHand = async () => {
  await stopClock()
  vi.useFakeTimers()
}

beforeEach(async () => {
  startClock()
  noteOpenStarted()
  stopAsking()
  forgetLanMemory()
  localStorage.clear()
  sessionStorage.clear()
  Object.assign(net, { permission: 'granted', name: 'hidden', nameMs: 0, wt: false, at: { [IP]: ID }, service: true, rows: [row()], stops: [], asks: [], release: null, dialled: null })
  opened.sockets.length = 0
  opened.lan.mockReset().mockImplementation(async (_o: unknown, connect: () => Promise<unknown>) => { await connect(); return true })
  activateCloudPrinter.mockReset().mockRejectedValue(new Error('No path to the printer'))
  cancelActivation.mockReset()
  afterEachRoute.mockReset()
  Object.assign(window, { WebTransport: class {} })
  vi.stubGlobal('Request', class { get targetAddressSpace () { return '' } })
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11) Chrome/159.0.0.0 Safari/537.36', onLine: true, permissions: { query: async () => ({ state: net.permission }) } })
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.hostname === NAME) {
      if (net.name === 'answers' && net.nameMs) await sleep(net.nameMs)
      if (net.name === 'answers') return new Response('{"result":{"endpoint_id":"' + ID + '"}}')
      if (net.name === 'silent') {
        await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('gone', 'AbortError')))
          net.release = () => reject(new TypeError('Failed to fetch'))
        })
      }
      throw new TypeError('Failed to fetch')
    }
    const who = net.at[url.hostname]
    if (!who || url.protocol !== 'http:') throw new TypeError('Failed to fetch')
    net.asks.push(`${init?.method ?? 'GET'} ${url.href}`)
    if (init?.method === 'POST') net.stops.push(url.hostname)
    return new Response(JSON.stringify({ result: init?.method === 'POST' ? 'ok' : { endpoint_id: who } }))
  }))
  vi.spyOn(cloudApi, 'nearby').mockImplementation(async () => {
    if (!net.service) throw new TypeError('Failed to fetch')
    return { printers: net.rows } as never
  })
  vi.spyOn(cloudApi, 'nearby6').mockResolvedValue({ printers: [] } as never)
  cloudState.printers = []
  cloudState.ready = true
  store.state.config.instances = []
  store.state.config.apiUrl = ''
  Object.assign(printerPagesState, { notOpened: null, missing: null, reason: null, typed: null, refused: null, choices: null, looking: null })
  useStopRoutes(stopRoutes)
  installPrinterPages({ afterEach: afterEachRoute, currentRoute: route } as unknown as VueRouter, {
    activateLocalPrinter, activateCloudPrinter, cancelActivation, secure: { connectInPlace, permissionLine, openFailureLine, connectByAddress, answersPlain, directFailure }
  })
  page()
  await refreshCloudNearby()
})
afterEach(async () => {
  await stopClock()
  noteOpenStarted()
  net.release?.()
  delete (window as any).WebTransport
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a printer with one secure way, hidden on this network (KAN-13413)', () => {
  it('is not opened: the page says why, says that it can be connected to, and asks', async () => {
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(whyNotSecure(ID)).toBe('old-software')
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: true, action: 'Connect anyway', link: ID })
    await vi.waitFor(() => expect(plain()?.reach).toBe('yes'))
    expect(opened.sockets).toEqual([])
  })

  it('"Connect anyway" opens it at once; "Try again" never does', async () => {
    await openPrinterAt(SLUG)
    await expect(openPrinterAt(SLUG, true)).resolves.toBe(false)
    expect(opened.sockets).toEqual([])
    const started = Date.now()
    await expect(openPrinterAt(SLUG, true, true)).resolves.toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(opened.sockets).toEqual([WS])
    expect(printerPagesState.notOpened).toBeNull()
  }, 20000)

  it('an address this browser remembers is not a choice', async () => {
    localStorage.setItem('muonByAddress', JSON.stringify({ [ID]: IP }))
    localStorage.setItem('muon.plainChosen', JSON.stringify([ID]))
    await openPrinterAt(SLUG)
    expect(opened.sockets).toEqual([])
  })

  it('a choice still standing lets a slow name have its five seconds before anything plain', async () => {
    await openPrinterAt(SLUG)
    await openPrinterAt(SLUG, true, true)
    opened.sockets.length = 0
    net.name = 'silent'
    const started = Date.now()
    await expect(openPrinterAt(SLUG)).resolves.toBe(true)
    expect(Date.now() - started).toBeGreaterThan(4500)
    expect(opened.sockets).toEqual([WS])
  }, 30000)

  it.each([
    ['after an hour', () => { vi.spyOn(Date, 'now').mockReturnValue(Date.now() + PLAIN_FOR_MS + 1000) }],
    ['once the network changed', () => { window.dispatchEvent(new Event('online')) }],
    ['in another tab', () => { forgetEveryPlain() }],
    ['at another address', () => { net.at = { '192.168.2.9': ID }; net.rows = [row({ local_addrs: ['192.168.2.9'] })] }]
  ])('the choice is over %s', async (_when, change) => {
    await openPrinterAt(SLUG)
    await openPrinterAt(SLUG, true, true)
    opened.sockets.length = 0
    change()
    await refreshCloudNearby()
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(opened.sockets).toEqual([])
    expect(plain()).toBeTruthy()
  }, 30000)
})

describe('a page the browser keeps off the network (KAN-14059)', () => {
  it('has the addresses for its stop: once the browser allows it, a press goes to the printer’s plain one', async () => {
    net.permission = 'denied'
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
    expect(plainHostsOnPage(ID)).toContain(IP)
    // Allowed in the address bar, with the page still standing: its stop goes there.
    net.permission = 'granted'
    await press().catch(() => {})
    await vi.waitFor(() => expect(net.stops).toContain(IP))
  }, 30000)
})

describe('a printer whose secure name works and that has no second secure way', () => {
  it.each([['at once', 0], ['slowly', 3000]])('answering %s, it opens and nothing is asked', async (_how, ms) => {
    net.name = 'answers'
    net.nameMs = ms
    const asked = vi.fn()
    const watcher = new Vue()
    watcher.$watch(() => !!printerPagesState.notOpened?.plain, shown => { if (shown) asked() })
    await expect(openPrinterAt(SLUG)).resolves.toBe(true)
    await sleep(6000 - ms)
    watcher.$destroy()
    expect(asked).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toBeNull()
    expect(opened.sockets).toEqual([`wss://${NAME}/websocket`])
    // Its plain address was not even asked who is there.
    expect(net.asks).toEqual([])
  }, 30000)
})

describe('a browser that keeps this page off the local network', () => {
  it.each([
    ['with no second secure way', null],
    ['with both secure ways blocked', { port: 7128, cert_hashes: [HASH] }]
  ])('%s: the line about allowing it, and no question', async (_what, wt) => {
    net.permission = 'denied'
    net.rows = [row({ wt })]
    await refreshCloudNearby()
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(printerPagesState.notOpened?.line).toContain("Allow 'local network access' for control.muon3d.com")
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
    expect(printerPagesState.notOpened?.action).toBeUndefined()
    expect(plain()).toBeUndefined()
    expect(opened.sockets).toEqual([])
    expect(net.asks).toEqual([])
  }, 30000)
})

describe('a name that is slow', () => {
  it('starts nothing plain, and after five seconds the page shows while it goes on being asked', async () => {
    net.name = 'silent'
    const opening = openPrinterAt(SLUG)
    await sleep(4000)
    expect(plain()).toBeFalsy()
    await sleep(1600)
    expect(plain()).toBeTruthy()
    expect(printerPagesState.notOpened?.trying).toBe(true)
    expect(whyNotSecure(ID)).toBe('pending')
    expect(opened.sockets).toEqual([])
    // It can be chosen while the name is still asked.
    await expect(openPrinterAt(SLUG, true, true)).resolves.toBe(true)
    expect(opened.sockets).toEqual([WS])
    net.release?.()
    await opening
  }, 30000)

  it('the way without the name is started beside it', async () => {
    net.name = 'silent'
    net.wt = true
    net.rows = [row({ wt: { port: 7128, cert_hashes: [HASH] } })]
    await refreshCloudNearby()
    const started = Date.now()
    await expect(openPrinterAt(SLUG)).resolves.toBe(true)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(opened.lan).toHaveBeenCalledTimes(1)
    expect(opened.sockets).toEqual([])
  }, 20000)
})

describe('a secure way that answers later', () => {
  it('opens the printer by itself from the page, and the page goes', async () => {
    await openPrinterAt(SLUG)
    net.wt = true
    net.rows = [row({ wt: { port: 7128, cert_hashes: [HASH] } })]
    await vi.waitFor(() => expect(opened.lan).toHaveBeenCalledTimes(1), { timeout: 15000 })
    await vi.waitFor(() => expect(printerPagesState.notOpened).toBeNull())
    expect(opened.sockets).toEqual([])
  }, 30000)

  it('not once the person has gone to another printer', async () => {
    await openPrinterAt(SLUG)
    page('oak-0001')
    net.wt = true
    net.rows = [row({ wt: { port: 7128, cert_hashes: [HASH] } })]
    await sleep(12000)
    expect(opened.lan).not.toHaveBeenCalled()
  }, 30000)

  const upload = () => {
    store.commit('files/setUpdateFileUpload', { filepath: 'gcodes/part.gcode', loaded: 1, size: 9, speed: 0, percent: 1, unit: 'kB', complete: false, cancelled: false })
    return () => store.commit('files/setRemoveFileUpload', 'gcodes/part.gcode')
  }
  const answers = () => {
    net.wt = true
    net.rows = [row({ wt: { port: 7128, cert_hashes: [HASH] } })]
  }
  /** What the open connection is busy with. Each returns what finishes it. */
  const work: Array<[string, () => Promise<() => void>]> = [
    ['an upload', async () => upload()],
    ['a print start the page waits for', async () => {
      store.commit('wait/setAddWait', 'printStart')
      return () => store.commit('wait/setRemoveWait', 'printStart')
    }],
    ['a print start on its way', async () => {
      let finish = () => {}
      const start = await guardedStart({
        key: 'busy',
        read: async () => ({ status: { print_stats: { state: 'standby', filename: '' } } }),
        readQueue: async () => ({ status: 404, body: null }),
        start: () => new Promise<void>(resolve => { finish = resolve })
      })
      expect(start.kind).toBe('sent')
      return () => finish()
    }]
  ]

  it.each(work)('waits for %s, and takes over once that is finished', async (_what, begin) => {
    await openPrinterAt(SLUG)
    const finish = await begin()
    try {
      answers()
      await sleep(12000)
      expect(opened.lan).not.toHaveBeenCalled()
      expect(plain()?.looking).toBe(true)
    } finally {
      finish()
    }
    await vi.waitFor(() => expect(opened.lan).toHaveBeenCalledTimes(1), { timeout: 15000 })
    await vi.waitFor(() => expect(printerPagesState.notOpened).toBeNull())
    expect(opened.sockets).toEqual([])
  }, 45000)

  it('waits for an upload that begins while the secure way is being dialled too', async () => {
    await openPrinterAt(SLUG)
    let finish = () => {}
    const dialled = new Promise<void>(resolve => {
      net.dialled = () => {
        net.dialled = null
        finish = upload()
        resolve()
      }
    })
    answers()
    await dialled
    await sleep(1000)
    expect(opened.lan).not.toHaveBeenCalled()
    finish()
    await vi.waitFor(() => expect(opened.lan).toHaveBeenCalledTimes(1), { timeout: 25000 })
  }, 45000)

  it('goes on for half an hour at most, waiting included, then says so; "Try again" starts anew', async () => {
    await clockByHand()
    const open = async (clicked = false) => {
      const opening = openPrinterAt(SLUG, clicked)
      await vi.advanceTimersByTimeAsync(8000)
      await expect(opening).resolves.toBe(false)
    }
    await open()
    const finish = upload()
    try {
      await vi.advanceTimersByTimeAsync(29 * 60_000)
      expect(plain()).toMatchObject({ looking: true, gaveUp: false })
      await vi.advanceTimersByTimeAsync(2 * 60_000)
      expect(plain()).toMatchObject({ looking: false, gaveUp: true })
    } finally {
      finish()
    }
    const reads = vi.mocked(cloudApi.nearby).mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(vi.mocked(cloudApi.nearby).mock.calls.length).toBe(reads)
    expect(plain()).toBeTruthy()
    await open(true)
    expect(plain()).toMatchObject({ looking: true, gaveUp: false })
    answers()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(opened.lan).toHaveBeenCalledTimes(1)
    expect(printerPagesState.notOpened).toBeNull()
  }, 60000)

  it('an upload never holds back the emergency stop', async () => {
    await openPrinterAt(SLUG)
    const finish = upload()
    try {
      await expect(press()).resolves.toBe('stopped')
      expect(new Set(net.stops)).toEqual(new Set([IP]))
    } finally {
      finish()
    }
  })
})

describe('one reason per case, and none guessed', () => {
  it.each([
    ['no certificate', { secure_name: null }, 'no-certificate'],
    ['the other way offered and failing', { wt: { port: 7128, cert_hashes: [HASH] } }, 'neither']
  ])('%s', async (_what, over, why) => {
    net.rows = [row(over)]
    await refreshCloudNearby()
    await openPrinterAt(SLUG)
    expect(plain()).toBeTruthy()
    expect(whyNotSecure(ID)).toBe(why)
    expect(opened.sockets).toEqual([])
  }, 20000)

  it.each([
    ['the service out of reach', false, 'no-service'],
    ['the service does not see it here', true, 'not-here']
  ])('a saved printer, %s', async (_what, service, why) => {
    store.state.config.instances = [{ name: 'Maple e5ca', apiUrl: `http://${IP}`, socketUrl: WS, active: false, endpointId: ID }]
    net.service = service
    net.rows = []
    await refreshCloudNearby()
    await openPrinterAt(SLUG)
    expect(whyNotSecure(ID)).toBe(why)
    expect(plain()).toBeTruthy()
    expect(opened.sockets).toEqual([])
  }, 20000)

  it('a printer saved by its address alone asks too, and opens on the press', async () => {
    const saved = { name: 'Shed', apiUrl: `http://${IP}`, socketUrl: WS, active: false }
    net.at = {}
    vi.mocked(fetch).mockImplementation(async (_i, init) => new Response(JSON.stringify({ result: init?.method === 'POST' ? 'ok' : { name: 'Shed' } })))
    store.state.config.instances = [saved]
    net.rows = []
    const { slugForInstance } = await import('..')
    const slug = slugForInstance(saved)
    page(slug)
    await expect(openPrinterAt(slug)).resolves.toBe(false)
    expect(whyNotSecure(null)).toBe('no-id')
    expect(opened.sockets).toEqual([])
    await expect(openPrinterAt(slug, true, true)).resolves.toBe(true)
    expect(opened.sockets).toEqual([WS])
  }, 20000)

  describe('an account printer while Muon3D does not answer', () => {
    /** An open that waits, and what the test ends it with. */
    const hang = () => {
      let end!: { answer: () => void, fail: () => void }
      activateCloudPrinter.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        end = { answer: resolve, fail: () => reject(new Error("Maple didn't open over the cloud")) }
      }))
      return { answer: () => end.answer(), fail: () => end.fail() }
    }
    const status = (over: object = {}) => { cloudState.status = { [ID]: { reachable: true, via: 'relay', lastContactAt: Date.now(), ...over } } as never }
    beforeEach(async () => {
      await clockByHand()
      cloudState.printers = [{ id: ID, name: 'Maple e5ca', online: true, secure_name: NAME }] as never
      cloudState.status = {}
    })
    afterEach(() => { cloudState.status = {} })

    it('asks after fifteen seconds, and an answer that comes later opens it', async () => {
      const muon3d = hang()
      const opening = openPrinterAt(SLUG)
      await vi.advanceTimersByTimeAsync(12_000)
      expect(activateCloudPrinter).toHaveBeenCalledTimes(1)
      expect(plain()).toBeFalsy()
      await vi.advanceTimersByTimeAsync(6000)
      expect(printerPagesState.notOpened).toMatchObject({ action: 'Connect anyway', trying: true })
      expect(opened.sockets).toEqual([])
      muon3d.answer()
      await expect(opening).resolves.toBe(true)
      expect(printerPagesState.notOpened).toBeNull()
      expect(opened.sockets).toEqual([])
    })

    it('asks when the list names it on this network only after Muon3D was started', async () => {
      net.rows = []
      await refreshCloudNearby()
      const muon3d = hang()
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(20_000)
      expect(activateCloudPrinter).toHaveBeenCalledTimes(1)
      expect(plain()).toBeFalsy()
      net.rows = [row()]
      await refreshCloudNearby()
      await vi.advanceTimersByTimeAsync(1500)
      expect(plain()).toBeTruthy()
      muon3d.fail()
      await vi.advanceTimersByTimeAsync(5000)
      await opening
    })

    it('"Connect anyway" does not wait for it, and its later failure changes nothing', async () => {
      net.name = 'silent'
      const muon3d = hang()
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(18_000)
      const pressed = openPrinterAt(SLUG, true, true)
      await vi.advanceTimersByTimeAsync(1000)
      await expect(pressed).resolves.toBe(true)
      expect(opened.sockets).toEqual([WS])
      muon3d.fail()
      await vi.advanceTimersByTimeAsync(5000)
      await opening
      expect(printerPagesState.notOpened).toBeNull()
      expect(opened.sockets).toEqual([WS])
    })

    describe('and another printer is open', () => {
      const walnut = { name: 'Walnut 8987', apiUrl: 'http://10.1.1.5', socketUrl: 'ws://10.1.1.5/websocket', active: true, endpointId: 'b2'.repeat(32) }
      const mayTakeOver = () => (activateCloudPrinter.mock.calls.at(-1)![1] as () => boolean)()
      beforeEach(() => {
        store.state.config.instances = [walnut]
        store.state.config.apiUrl = walnut.apiUrl
      })

      it.each([
        ['a click on it', (slug: string) => { openPrinterAt(slug).catch(() => {}) }],
        ['the Back button', (slug: string) => { afterEachRoute.mock.calls[0][0]({ params: { printer: slug } }, { params: { printer: SLUG } }) }]
      ])('going back to it by %s ends the open that waits', async (_how, back) => {
        const muon3d = hang()
        const opening = openPrinterAt(SLUG).catch(() => {})
        await vi.advanceTimersByTimeAsync(18_000)
        expect(plain()).toBeTruthy()
        expect(mayTakeOver()).toBe(true)
        expect(pageWaitsFor()).toBe('Maple e5ca')
        const slug = slugForInstance(walnut)
        page(slug)
        back(slug)
        expect(cancelActivation).toHaveBeenCalledTimes(1)
        expect(mayTakeOver()).toBe(false)
        expect(pageWaitsFor()).toBeNull()
        expect(printerPagesState.notOpened).toBeNull()
        muon3d.fail()
        await vi.advanceTimersByTimeAsync(5000)
        await opening
        expect(printerPagesState.notOpened).toBeNull()
      })

      it('what was said of the other one is not said on the way back to the open one (KAN-13834)', async () => {
        const muon3d = hang()
        const slug = slugForInstance(walnut)
        const go = (to: string, from: string) => { page(to); afterEachRoute.mock.calls[0][0]({ params: { printer: to } }, { params: { printer: from } }) }
        go(SLUG, slug)
        await vi.advanceTimersByTimeAsync(18_000)
        expect(printerPagesState.reason).toContain('Maple')
        go(slug, SLUG)
        expect(printerPagesState.reason).toBeNull()
        muon3d.fail()
        await vi.advanceTimersByTimeAsync(5000)
        expect(printerPagesState.reason).toBeNull()
      })

      it('another page of the open printer ends nothing', async () => {
        const slug = slugForInstance(walnut)
        page(slug)
        afterEachRoute.mock.calls[0][0]({ params: { printer: slug } }, { params: { printer: slug } })
        expect(cancelActivation).not.toHaveBeenCalled()
      })

      it.each([
        ['an upload', () => {
          store.commit('files/setUpdateFileUpload', { filepath: 'gcodes/part.gcode', loaded: 1, size: 9, speed: 0, percent: 1, unit: 'kB', complete: false, cancelled: false })
          return () => store.commit('files/setRemoveFileUpload', 'gcodes/part.gcode')
        }],
        ['a print start', () => {
          store.commit('wait/setAddWait', 'printStart')
          return () => store.commit('wait/setRemoveWait', 'printStart')
        }]
      ])('%s on it that began while the page tried Muon3D again is not cut off', async (_what, begin) => {
        const opening = openPrinterAt(SLUG).catch(() => {})
        await vi.advanceTimersByTimeAsync(8000)
        await opening
        const muon3d = hang()
        const tried = activateCloudPrinter.mock.calls.length
        for (let i = 0; i < 5; i++) {
          status()
          await vi.advanceTimersByTimeAsync(3000)
        }
        expect(activateCloudPrinter).toHaveBeenCalledTimes(tried + 1)
        expect(mayTakeOver()).toBe(true)
        const finish = begin()
        try {
          expect(mayTakeOver()).toBe(false)
        } finally {
          finish()
        }
        expect(mayTakeOver()).toBe(true)
        muon3d.fail()
      })
    })

    it('says "no access" when the account refuses it meanwhile, and tries no more', async () => {
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(8000)
      await opening
      const tried = activateCloudPrinter.mock.calls.length
      activateCloudPrinter.mockRejectedValue(Object.assign(new Error('no'), { status: 403 }))
      for (let i = 0; i < 15; i++) {
        status()
        await vi.advanceTimersByTimeAsync(3000)
      }
      expect(printerPagesState.refused).toEqual({ slug: SLUG, printerId: ID })
      expect(printerPagesState.notOpened).toBeNull()
      expect(activateCloudPrinter).toHaveBeenCalledTimes(tried + 1)
    })

    it('"Connect anyway" ends the open over Muon3D at the press; one that is open by then stays', async () => {
      const muon3d = hang()
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(18_000)
      const pressed = openPrinterAt(SLUG, true, true)
      expect(cancelActivation).toHaveBeenCalledTimes(1)
      cloudState.activePrinterId = ID
      store.state.config.apiUrl = MANAGED_API_URL
      try {
        await vi.advanceTimersByTimeAsync(3000)
        await pressed
        expect(opened.sockets).toEqual([])
      } finally {
        cloudState.activePrinterId = null
        store.state.config.apiUrl = ''
      }
      muon3d.fail()
      await vi.advanceTimersByTimeAsync(5000)
      await opening
    })

    it('a stop goes to its address meanwhile', async () => {
      const muon3d = hang()
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(18_000)
      expect(plain()).toBeTruthy()
      const stopping = press()
      await vi.advanceTimersByTimeAsync(5000)
      await expect(stopping).resolves.toBe('stopped')
      expect(net.stops).toContain(IP)
      expect(opened.sockets).toEqual([])
      muon3d.fail()
      await vi.advanceTimersByTimeAsync(5000)
      await opening
    })

    it('goes on after Muon3D failed: once its status is read over Muon3D again, it opens by itself', async () => {
      const opening = openPrinterAt(SLUG).catch(() => {})
      await vi.advanceTimersByTimeAsync(8000)
      await opening
      expect(plain()).toMatchObject({ looking: true })
      const tried = activateCloudPrinter.mock.calls.length
      // Not on an answer it gave over Bluetooth, nor on an old one.
      status({ via: 'bluetooth' })
      await vi.advanceTimersByTimeAsync(11_000)
      status({ lastContactAt: Date.now() - 60_000 })
      await vi.advanceTimersByTimeAsync(11_000)
      expect(activateCloudPrinter).toHaveBeenCalledTimes(tried)
      activateCloudPrinter.mockResolvedValue(undefined)
      for (let i = 0; i < 5; i++) {
        status()
        await vi.advanceTimersByTimeAsync(3000)
      }
      expect(activateCloudPrinter).toHaveBeenCalledTimes(tried + 1)
      expect(printerPagesState.notOpened).toBeNull()
      expect(opened.sockets).toEqual([])
    })
  })

  it('an account printer on this network that Muon3D cannot carry asks as well', async () => {
    cloudState.printers = [{ id: ID, name: 'Maple e5ca', online: true, secure_name: NAME }] as never
    await openPrinterAt(SLUG).catch(() => {})
    expect(plain()).toBeTruthy()
    expect(printerPagesState.notOpened?.link).toBeNull()
    expect(opened.sockets).toEqual([])
  }, 20000)
})

describe('the emergency stop, on every state of the page', () => {
  const stopsHere = async () => {
    await expect(press()).resolves.toBe('stopped')
    expect(new Set(net.stops)).toEqual(new Set([IP]))
    expect(opened.sockets).toEqual([])
  }

  it('while it is opening', async () => {
    net.name = 'silent'
    const opening = openPrinterAt(SLUG)
    await sleep(1000)
    expect(plain()).toBeFalsy()
    await stopsHere()
    net.release?.()
    noteOpenStarted()
    await opening
  }, 30000)

  it('while the page says that it is still trying', async () => {
    net.name = 'silent'
    const opening = openPrinterAt(SLUG)
    await sleep(5500)
    expect(printerPagesState.notOpened?.trying).toBe(true)
    await stopsHere()
    net.release?.()
    noteOpenStarted()
    await opening
  }, 30000)

  it('while the page asks, with "Connect anyway" never pressed', async () => {
    await openPrinterAt(SLUG)
    await stopsHere()
    expect(plain()).toBeTruthy()
  })

  it('while the browser asks: it goes the moment that is answered', async () => {
    net.permission = 'prompt'
    vi.mocked(fetch).mockImplementationOnce(fetch as never)
    await openPrinterAt(SLUG)
    const pressed = press()
    await sleep(500)
    expect(net.stops).toEqual([])
    net.permission = 'granted'
    await expect(pressed).resolves.toBe('stopped')
    expect(new Set(net.stops)).toEqual(new Set([IP]))
  }, 20000)

  it('while the page says it does not answer: it goes as soon as it does', async () => {
    net.at = {}
    await openPrinterAt(SLUG)
    await vi.waitFor(() => expect(plain()?.reach).toBe('no'))
    const pressed = press()
    await sleep(400)
    net.at = { [IP]: ID }
    await expect(pressed).resolves.toBe('stopped')
  }, 20000)

  it('with another printer still connected: that one is never stopped', async () => {
    store.state.config.instances = [{ name: 'Oak', apiUrl: 'http://192.168.2.50', socketUrl: 'ws://192.168.2.50/websocket', active: true, endpointId: 'oak' }]
    store.state.config.apiUrl = 'http://192.168.2.50'
    net.at['192.168.2.50'] = 'oak'
    await openPrinterAt(SLUG)
    expect(openPrinter(store as never)?.id).toBe(ID)
    await stopsHere()
  }, 20000)

  it('at an address another printer has now it stops nothing', async () => {
    await openPrinterAt(SLUG)
    net.at = { [IP]: 'oak' }
    await expect(press()).resolves.toBe('failed')
    expect(net.stops).toEqual([])
  }, 20000)

  it('goes by its own name on this network too, where the list has an old address', async () => {
    net.at = { 'muon-maple-e5ca.local': ID }
    await openPrinterAt(SLUG)
    await expect(press()).resolves.toBe('stopped')
    expect(new Set(net.stops)).toEqual(new Set(['muon-maple-e5ca.local']))
  }, 20000)

  it('after "Connect anyway" has failed', async () => {
    await openPrinterAt(SLUG)
    vi.mocked(activateLocalPrinter).mockResolvedValueOnce(false)
    await expect(openPrinterAt(SLUG, true, true)).resolves.toBe(false)
    expect(printerPagesState.notOpened?.line).toContain("didn't open")
    await stopsHere()
  }, 20000)
})

describe('a nearby printer that is not open in this browser: its stop needs no answer and no open (KAN-13413)', () => {
  /** What reached the printer at its plain address: only who it is, and the stop. Nothing is opened there. */
  const onlyTheStop = () => {
    expect(new Set(net.asks)).toEqual(new Set([`GET http://${IP}/server/muon/identity`, `POST http://${IP}/printer/emergency_stop`]))
    expect(opened.sockets).toEqual([])
    expect(opened.lan).not.toHaveBeenCalled()
    expect(plainChosen(ID)).toBe(false)
  }
  /** The main mouse button going down, which is the press (KAN-13583). */
  const mouseDown = (el: Element) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 1 }))
  const arrived = () => vi.waitFor(() => expect(net.stops).toContain(IP), { timeout: 3000 })

  /** The real bar on the printer's page. What it shows besides the stop is stood in for. */
  const bar = () => shallowMount(AppBar, {
    vuetify: new Vuetify(),
    computed: {
      phone: () => false,
      printerFrame: () => true,
      sectionContext: () => ({ foreign: false }),
      authenticated: () => false,
      socketConnected: () => false,
      klippyReady: () => false,
      topNavPowerToggle: () => null,
      onHome: () => false
    },
    mocks: {
      $store: store,
      $route: { name: 'Overview', path: `/${SLUG}`, fullPath: `/${SLUG}`, params: { printer: SLUG } },
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key
    },
    stubs: {
      HeaderStop,
      CloudSuiteSelector: true,
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
  const question = () => mount(PrinterOpening, { vuetify: new Vuetify(), propsData: { slug: SLUG }, mocks: { $store: store }, stubs: ['router-link', 'link-printer-dialog'] })

  /** Each menu opens at a spot of its own: a quick second press at one spot is a rule of its own (second-press.ts). */
  let spot = 100

  it.each([
    ['with a secure name that does not answer', {}],
    ['with no secure way at all', { secure_name: null }]
  ])('from its card\'s menu, %s', async (_what, over) => {
    net.rows = [row(over)]
    await refreshCloudNearby()
    route.params = {}
    const entry = { ...activePrintTile('printing').entry, key: ID, name: 'Maple e5ca', endpointId: ID, active: null, cloud: undefined, saved: [], beside: discoveryState.cloud[0] }
    const w = mount(TileActions, { vuetify: new Vuetify(), i18n, propsData: { name: 'Maple e5ca', actions: [], entry }, mocks: { $store: store }, stubs: { 'frame-icon': true }, attachTo: document.body })
    w.get('button').element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: spot += 100, clientY: 300 }))
    await sleep(60)
    mouseDown(document.querySelector('[data-action="estop"]')!)
    await arrived()
    onlyTheStop()
    // Its page was never asked for, so nothing was answered either.
    expect(printerPagesState.notOpened).toBeNull()
    w.destroy()
  }, 20000)

  it('from the bar on the page that asks: a press neither answers the question nor closes it', async () => {
    await openPrinterAt(SLUG)
    await vi.waitFor(() => expect(plain()?.reach).toBe('yes'))
    const asked = question()
    const header = bar()
    const held = printerPagesState.notOpened
    expect(asked.find('[data-tid="printer-opening-anyway"]').exists()).toBe(true)
    expect(asked.find('[data-tid="printer-opening-stop-goes"]').text()).toBe('The emergency stop works either way.')
    expect(net.stops).toEqual([])
    mouseDown(header.findComponent(HeaderStop).element)
    await arrived()
    onlyTheStop()
    await sleep(300)
    expect(printerPagesState.notOpened).toBe(held)
    expect(asked.find('[data-tid="printer-opening-anyway"]').exists()).toBe(true)
    header.destroy()
    asked.destroy()
  }, 20000)

  it('from the bar at the first moment of the page, before anything has answered or is asked', async () => {
    net.name = 'silent'
    const opening = openPrinterAt(SLUG)
    const header = bar()
    expect(header.findComponent(HeaderStop).exists()).toBe(true)
    expect(printerPagesState.notOpened).toBeNull()
    mouseDown(header.findComponent(HeaderStop).element)
    await arrived()
    onlyTheStop()
    header.destroy()
    net.release?.()
    noteOpenStarted()
    await opening
  }, 30000)
})

describe('a yes is for one printer (KAN-13413)', () => {
  const OAK = 'b2'.repeat(32)

  it('not for another printer', async () => {
    net.rows = [row(), row({ printer_id: OAK, name: 'Oak 0001', local_addrs: ['192.168.2.9'], secure_name: null })]
    net.at['192.168.2.9'] = OAK
    await refreshCloudNearby()
    await openPrinterAt(SLUG)
    await openPrinterAt(SLUG, true, true)
    opened.sockets.length = 0
    page('oak-0001')
    await expect(openPrinterAt('oak-0001')).resolves.toBe(false)
    expect(plain()?.id).toBe(OAK)
    expect(opened.sockets).toEqual([])
  }, 30000)

  // The page's address names another printer between the offer and the press.
  const asksAfresh = async (slug: string) => {
    await expect(openPrinterAt(slug, true, true)).resolves.toBe(false)
    expect(opened.sockets).toEqual([])
    expect(printerPagesState.notOpened?.action).toBe('Connect anyway')
  }

  it('nor for a saved one that the page’s address names by the time of the press: that one is asked about first', async () => {
    await openPrinterAt(SLUG)
    expect(plain()?.id).toBe(ID)
    net.at = { [IP]: OAK }
    const other = { name: 'Maple e5ca', apiUrl: `http://${IP}`, socketUrl: WS, active: false, endpointId: OAK }
    store.state.config.instances = [other]
    expect(slugForInstance(other)).toBe(SLUG)
    await asksAfresh(SLUG)
    expect(plain()?.id).toBe(OAK)
    // Now it was.
    await expect(openPrinterAt(SLUG, true, true)).resolves.toBe(true)
    expect(opened.sockets).toEqual([WS])
  }, 30000)

  it('nor for a listed one that goes by the name by then', async () => {
    await openPrinterAt(SLUG)
    expect(plain()?.id).toBe(ID)
    net.at = { [IP]: OAK }
    net.rows = [row({ printer_id: OAK })]
    await refreshCloudNearby()
    await asksAfresh(SLUG)
    expect(plain()?.id).toBe(OAK)
  }, 30000)

  it('and one without an id is only itself, not another entry with its name and address', async () => {
    const shed = { name: 'Shed', apiUrl: `http://${IP}`, socketUrl: WS, active: false, savedAt: 1 }
    vi.mocked(fetch).mockImplementation(async (_i, init) => new Response(JSON.stringify({ result: init?.method === 'POST' ? 'ok' : { name: 'Shed' } })))
    net.rows = []
    store.state.config.instances = [shed]
    const slug = slugForInstance(shed)
    page(slug)
    await openPrinterAt(slug)
    expect(plain()?.id).toBeNull()
    store.state.config.instances = [{ ...shed, savedAt: 2 }]
    await asksAfresh(slug)
    await expect(openPrinterAt(slug, true, true)).resolves.toBe(true)
    expect(opened.sockets).toEqual([WS])
  }, 30000)

  it('nor for another printer that has the same address now', async () => {
    await openPrinterAt(SLUG)
    await openPrinterAt(SLUG, true, true)
    opened.sockets.length = 0
    net.at = { [IP]: OAK }
    // By the one that was chosen: what answers there is not it.
    await openPrinterAt(SLUG)
    // By the new one's own page: it is asked about for itself.
    net.rows = [row({ printer_id: OAK, name: 'Oak 0001', secure_name: null })]
    await refreshCloudNearby()
    page('oak-0001')
    await expect(openPrinterAt('oak-0001')).resolves.toBe(false)
    expect(plain()?.id).toBe(OAK)
    expect(opened.sockets).toEqual([])
  }, 30000)
})
