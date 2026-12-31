/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: an open printer on no account, whose secure name this network hides or which has none, still opens
 * securely on this network. Only the printer (the WebTransport dial, its certificate check) and the page's two openers
 * are stood in for; the order, the list and the gate on `ws://` are the real ones.
 */
import Vue from 'vue'
import { running } from '@/services/control/stop-running'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
  /** The hash the printer's certificate really has. */
  hash: 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG=',
  wasm: true,
  dialled: [] as string[],
  requests: [] as string[],
  sockets: [] as string[],
  hold: null as null | Promise<void>
}))

vi.mock('../iroh', async (orig) => ({
  ...(await orig<object>()),
  webTransportAvailable: vi.fn(async () => world.wasm),
  dialWebTransport: vi.fn(async (url: string, hashes: string[], printerId: string) => {
    world.dialled.push(url)
    // As muon-link-web does: a certificate that does not match the pinned hashes sets up no session, nor does another printer.
    if (!hashes.includes(world.hash) || printerId !== 'p1') throw new Error('wt: closed')
    const held = world.hold
    world.hold = null
    if (held) await held
    return {
      closed: false,
      close: vi.fn(),
      openWebSocket: vi.fn(),
      fetch: vi.fn(async (path: string) => { world.requests.push(path); return new Response('{"result":"ok"}', { status: 200 }) })
    }
  })
}))

const opened = vi.hoisted(() => ({ lan: vi.fn(), local: vi.fn(), reopen: vi.fn() }))
vi.mock('../activate', async (orig) => ({
  ...(await orig<object>()),
  webTransportReopen: () => opened.reopen,
  activateWebTransportPrinter: opened.lan,
  activateLocalPrinter: opened.local
}))

const { default: store } = await import('@/store')
const { installPrinterPages, openPrinterAt, printerPagesState, slugForInstance } = await import('@/services/printer-pages')
const { connectInPlace, noWayHere, openOnNetwork } = await import('../connect-in-place')
const { connectByAddress, directFailure } = await import('../direct-address')
const { allowPlain, forgetLanMemory, plainChosen } = await import('../wt-route')
const { notePlainBy } = await import('../plain-choice')
const { WT_API_URL } = await import('../origin')
const { discoveryState } = await import('../discovery')
const { stopAsking } = await import('../secure-head-start')
const { noteOpenStarted } = await import('@/services/printer-pages/generation')
const { localSession } = await import('../local-session')
const { noteAction } = await import('@/services/http-actions')
const { cloudState } = await import('../state')
const { sendStop, useStopRoutes } = await import('@/services/control/emergency-stop')
const { stopRoutes } = await import('@/services/control/stop-ways')

const NAME = 'abcdefghijklmnopqrst.muonlan.net'
const WRONG = 'ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210+/zyxwv='

function nearby (over: Record<string, unknown> = {}) {
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: 'p1', name: 'Elm 0a1b', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: NAME, wt: { port: 7128, cert_hashes: [world.hash] }, ...over }] as never
}

const open = (name: string | null = NAME) => connectInPlace({ name, label: 'Elm 0a1b', printerId: 'p1', headStart: true })

/** The secure name never resolves, as behind a router that hides private answers. */
const hidden = () => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (String(url).includes('muonlan.net')) throw new TypeError('Failed to fetch')
  return new Response('{"result":{"endpoint_id":"p1"}}', { status: 200 })
}))

beforeEach(() => {
  vi.unstubAllGlobals()
  // A name an earlier test left being asked must not move this one.
  stopAsking()
  // Nor may a page an earlier test left waiting for the list open anything now.
  noteOpenStarted()
  forgetLanMemory()
  localStorage.clear()
  sessionStorage.clear()
  cloudState.printers = []
  Object.assign(world, { wasm: true, dialled: [], requests: [], sockets: [], hold: null })
  Object.assign(window, { WebTransport: class {} })
  vi.stubGlobal('WebSocket', class { constructor (url: string) { world.sockets.push(url) } close () {} })
  vi.stubGlobal('Request', class { get targetAddressSpace () { return '' } })
  hidden()
  opened.lan.mockReset().mockImplementation(async (_o: unknown, connect: () => Promise<unknown>) => { await connect(); return true })
  // The real one opens the printer's socket: a plain one costs the tab its lock.
  opened.local.mockReset().mockImplementation(async (instance: { socketUrl: string }) => { new WebSocket(instance.socketUrl).close(); return true })
  nearby()
})
afterEach(() => { delete (window as any).WebTransport })

describe('an open printer on no account', () => {
  it('with a hidden name opens over WebTransport within 3 s, and no ws:// is ever attempted', async () => {
    const started = Date.now()
    expect(await open()).toEqual({ ok: true })
    expect(Date.now() - started).toBeLessThan(3000)
    expect(world.dialled).toEqual(['https://192.168.1.20:7128/muon/wt/1'])
    expect(opened.lan).toHaveBeenCalledTimes(1)
    expect(opened.local).not.toHaveBeenCalled()
    expect(world.sockets).toEqual([])
  })

  it('with no secure name at all opens the same way', async () => {
    nearby({ secureName: null })
    expect(await open(null)).toEqual({ ok: true })
    expect(world.sockets).toEqual([])
  })

  it('a name that answers in its head start wins, and nothing is dialled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"result":{}}', { status: 200 })))
    expect(await open()).toEqual({ ok: true })
    expect(world.dialled).toEqual([])
    expect(opened.lan).not.toHaveBeenCalled()
  })

  it('a hash the printer does not have opens nothing', async () => {
    nearby({ wt: { port: 7128, cert_hashes: [WRONG] } })
    expect((await open()).ok).toBe(false)
    expect(opened.lan).not.toHaveBeenCalled()
    expect(world.sockets).toEqual([])
  }, 20000)

  it('an older printer that offers no route is as before: nothing dialled', async () => {
    nearby({ wt: null })
    expect((await open()).ok).toBe(false)
    expect(world.dialled).toEqual([])
    expect((await open(null))).toEqual({ ok: false, why: 'bad-name' })
  }, 20000)

  it('a browser without WebTransport is as before', async () => {
    delete (window as any).WebTransport
    expect((await open()).ok).toBe(false)
    expect(world.dialled).toEqual([])
  }, 20000)

  it('a client build without the call opens nothing, and the plain way waits for the person as for every printer (KAN-13413)', async () => {
    world.wasm = false
    expect((await open()).ok).toBe(false)
    const plain = () => connectByAddress({ addrs: ['192.168.1.20'], label: 'Elm 0a1b', printerId: 'p1' })
    expect(await plain()).toMatchObject({ ok: false, why: 'unencrypted' })
    expect(world.sockets).toEqual([])
    allowPlain('p1')
    expect((await plain()).ok).toBe(true)
  }, 20000)
})

// No browser is named anywhere in the route: Safari, iPhone and iPad have WebTransport from 26.4 and take it as Chrome does.
describe('Safari on an iPhone, with WebTransport', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1'
  const safari = () => {
    vi.stubGlobal('navigator', { userAgent: ua })
    // No targetAddressSpace on a request: no local network access to ask for.
    vi.stubGlobal('Request', class {})
    hidden()
  }

  it('is not told there is no way before the route was tried, and opens over it', async () => {
    safari()
    expect(noWayHere('p1')).toBe(false)
    expect(await openOnNetwork({ name: NAME, label: 'Elm 0a1b', printerId: 'p1' })).toMatchObject({ opened: true, line: null })
    expect(opened.lan).toHaveBeenCalled()
    expect(world.sockets).toEqual([])
  })

  it('is told only once the route failed', async () => {
    safari()
    nearby({ wt: { port: 7128, cert_hashes: [WRONG] } })
    const result = await openOnNetwork({ name: NAME, label: 'Elm 0a1b', printerId: 'p1' })
    expect(result.line).toContain("secure address isn't answering")
    expect(noWayHere('p1')).toBe(true)
  }, 30000)

  it('and as before where this Safari has no WebTransport', () => {
    safari()
    delete (window as any).WebTransport
    expect(noWayHere('p1')).toBe(true)
  })
})

describe('the unencrypted way while the secure one is offered', () => {
  const plain = () => connectByAddress({ addrs: ['192.168.1.20'], label: 'Elm 0a1b', printerId: 'p1' })

  it('is not started before the secure way, which wins', async () => {
    expect(await plain()).toEqual({ ok: true, host: '192.168.1.20' })
    expect(opened.lan).toHaveBeenCalled()
    expect(world.sockets).toEqual([])
  })

  it('with the local network permission refused says so and offers no plain way (KAN-12812)', async () => {
    nearby({ wt: { port: 7128, cert_hashes: [WRONG] } })
    vi.stubGlobal('navigator', { ...navigator, permissions: { query: async () => ({ state: 'denied' }) } })
    expect(await plain()).toMatchObject({ ok: false, why: 'blocked' })
    expect(world.sockets).toEqual([])
  }, 20000)

  it('with the question put away says that, and keeps the choice to go without (KAN-12812)', async () => {
    nearby({ wt: { port: 7128, cert_hashes: [WRONG] } })
    vi.stubGlobal('navigator', { ...navigator, permissions: { query: async () => ({ state: 'prompt' }) } })
    const result = await plain()
    expect(result).toMatchObject({ ok: false, why: 'unencrypted', unanswered: true })
    expect(directFailure('Elm', result as never)?.line).toContain("wasn't answered")
  }, 60000)

  it('after the secure way fails, waits for the person to choose it', async () => {
    nearby({ wt: { port: 7128, cert_hashes: [WRONG] } })
    expect(await plain()).toMatchObject({ ok: false, why: 'unencrypted' })
    expect(world.sockets).toEqual([])
    allowPlain('p1')
    expect((await plain()).ok).toBe(true)
    expect(world.sockets).toEqual(['ws://192.168.1.20/websocket'])
  }, 20000)
})

describe('a page load (KAN-12763)', () => {
  it('of a printer saved by its hidden name opens over WebTransport, though the list lands after the load began', async () => {
    const saved = { name: 'Elm 0a1b', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true, endpointId: 'p1' }
    store.state.config.instances = [saved]
    store.state.config.apiUrl = ''
    cloudState.ready = true
    installPrinterPages({ afterEach: vi.fn(), currentRoute: { params: {} } } as never, {
      activateLocalPrinter: opened.local,
      activateCloudPrinter: vi.fn(),
      secure: { connectInPlace, permissionLine: () => null, openFailureLine: () => null, connectByAddress, directFailure: () => null }
    })
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    setTimeout(nearby, 4000)
    const started = Date.now()
    await openPrinterAt(slugForInstance(saved))
    // 12: nothing waited for the list.
    expect(Date.now() - started).toBeLessThan(3500)
    await vi.waitFor(() => expect(opened.lan).toHaveBeenCalledTimes(1), { timeout: 8000 })
    expect(opened.local).not.toHaveBeenCalled()
    expect(world.sockets).toEqual([])
    store.state.config.instances = []
  }, 20000)
})

describe('an automatic move while something is under way', () => {
  it('10. does not break into an action sent over HTTP, checked again at the last moment', async () => {
    store.state.config.apiUrl = 'http://192.168.1.20'
    localSession.instance = { name: 'Elm', apiUrl: 'http://192.168.1.20', socketUrl: 'x', active: true, endpointId: 'p1' }
    opened.lan.mockImplementation(async (o: { mayTakeOver?: () => boolean }, connect: () => Promise<unknown>) => {
      await connect()
      // A Wi-Fi change was sent while the session was being set up.
      noteAction(1)
      return o.mayTakeOver ? o.mayTakeOver() : true
    })
    try {
      expect((await open(null)).ok).toBe(false)
      opened.lan.mockClear()
      // Still under way: nothing is torn down.
      expect((await open(null)).ok).toBe(false)
      expect(opened.lan).not.toHaveBeenCalled()
    } finally {
      noteAction(-1)
      localSession.instance = null
      store.state.config.apiUrl = ''
    }
  })
})

describe('consent and a slow or late answer', () => {
  it('consent to the plain way is forgotten once the printer opened securely', async () => {
    allowPlain('p1')
    // Kept by the address alone, for a card the person had yet to confirm: this printer is who answered there (KAN-13412).
    allowPlain('host 192.168.1.50')
    notePlainBy('host 192.168.1.50', 'p1')
    expect(await open()).toEqual({ ok: true })
    expect(plainChosen('p1')).toBe(false)
    expect(plainChosen('host 192.168.1.50')).toBe(false)
  })

  it('a remembered plain address is asked about too while the service\'s list is not read', async () => {
    const saved = { name: 'Elm 0a1b', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true, endpointId: 'p1' }
    store.state.config.instances = [saved]
    store.state.config.apiUrl = ''
    cloudState.ready = true
    localStorage.setItem('muonByAddress', JSON.stringify({ p1: '192.168.1.20' }))
    const byAddress = vi.fn(async () => ({ ok: true as const, host: '192.168.1.20' }))
    installPrinterPages({ afterEach: vi.fn(), currentRoute: { params: {} } } as never, {
      activateLocalPrinter: opened.local,
      activateCloudPrinter: vi.fn(),
      secure: { connectInPlace, permissionLine: () => null, openFailureLine: () => null, connectByAddress: byAddress, directFailure: () => null }
    })
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    await openPrinterAt(slugForInstance(saved))
    expect(byAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened?.action).toBe('Connect anyway')
    store.state.config.instances = []
  }, 20000)

  it.each(['stop', 'upload', 'console command'])('KAN-15312: a failed late move during %s activity returns to WebTransport', async work => {
    vi.useFakeTimers()
    const socket = Vue.$socket
    const press = {}
    const setAddress = (apiUrl: string) => store.commit('config/setInitApiConfig', { apiUrl, socketUrl: '' })
    opened.reopen.mockReset().mockImplementation(async () => setAddress(WT_API_URL))
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"result":{}}'))
      .mockImplementationOnce(async () => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        return new Response('{"result":{}}')
      }))
    opened.lan.mockImplementation(async () => {
      setAddress(WT_API_URL)
      localSession.instance = { name: 'Elm', apiUrl: WT_API_URL, socketUrl: 'x', active: true, endpointId: 'p1' }
      return true
    })
    opened.local.mockImplementation(async () => {
      setAddress('')
      if (work === 'stop') running.add(press)
      if (work === 'upload') store.commit('files/setUpdateFileUpload', { filepath: 'test' })
      if (work === 'console command') Vue.$socket = { requests: [{ method: 'printer.gcode.script' }] } as never
      return false
    })
    try {
      const first = open()
      await vi.advanceTimersByTimeAsync(15000)
      expect(await first).toEqual({ ok: true })
      expect(opened.local).toHaveBeenCalledOnce()
      expect(opened.reopen).toHaveBeenCalledOnce()
      expect(store.state.config.apiUrl).toBe(WT_API_URL)
    } finally {
      running.delete(press)
      if (work === 'upload') store.commit('files/setRemoveFileUpload', 'test')
      Vue.$socket = socket
      localSession.instance = null
      setAddress('')
      vi.useRealTimers()
    }
  })

  it('a name that was only slow takes the printer back once it answers twice, never while busy', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!String(url).includes('muonlan.net')) return new Response('{"result":{"endpoint_id":"p1"}}')
      if (!calls++) await new Promise(resolve => setTimeout(resolve, 1500))
      return new Response('{"result":{}}', { status: 200 })
    }))
    opened.lan.mockImplementation(async (_o: unknown, connect: () => Promise<unknown>) => {
      await connect()
      store.state.config.apiUrl = WT_API_URL
      localSession.instance = { name: 'Elm', apiUrl: WT_API_URL, socketUrl: 'x', active: true, endpointId: 'p1' }
      return true
    })
    const allowed: boolean[] = []
    opened.local.mockReset().mockImplementation(async (_instance, _id, mayTakeOver) => {
      allowed.push(mayTakeOver())
      const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
      try {
        allowed.push(mayTakeOver())
      } finally {
        close()
      }
      allowed.push(mayTakeOver())
      return true
    })
    noteAction(1)
    try {
      expect(await open()).toEqual({ ok: true })
      expect(opened.lan).toHaveBeenCalledTimes(1)
      await new Promise(resolve => setTimeout(resolve, 9000))
      expect(opened.local).not.toHaveBeenCalled()
      noteAction(-1)
      await vi.waitFor(() => expect(opened.local).toHaveBeenCalledWith(
        expect.objectContaining({ apiUrl: `https://${NAME}` }), 'p1', expect.any(Function), undefined, false, undefined
      ), { timeout: 12000 })
      expect(allowed).toEqual([true, false, true])
    } finally {
      localSession.instance = null
      store.state.config.apiUrl = ''
    }
  }, 40000)
})

describe('the list landing after another printer was opened', () => {
  it('takes nothing off the screen', async () => {
    store.state.config.apiUrl = ''
    store.state.config.instances = []
    installPrinterPages({ afterEach: vi.fn(), currentRoute: { params: {} } } as never, {
      activateLocalPrinter: opened.local,
      activateCloudPrinter: vi.fn(),
      secure: { connectInPlace, permissionLine: () => null, openFailureLine: () => null, connectByAddress, directFailure: () => null }
    })
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    expect(await openPrinterAt('elm-0a1b')).toBe(false)
    store.state.config.apiUrl = 'http://192.168.1.9'
    nearby()
    await new Promise(resolve => setTimeout(resolve, 2500))
    expect(opened.lan).not.toHaveBeenCalled()
    store.state.config.apiUrl = ''
  })
})

describe('the emergency stop', () => {
  it('goes out over a session of its own while the printer is still opening', async () => {
    let release!: () => void
    world.hold = new Promise(resolve => { release = resolve })
    const opening = open(null)
    await vi.waitFor(() => expect(world.dialled).toHaveLength(1))
    useStopRoutes(stopRoutes)
    expect(await sendStop({ id: 'p1', apiUrl: '', name: 'Elm', store: null })).toBe('stopped')
    expect(world.requests).toContain('/printer/emergency_stop')
    release()
    await opening
  })
})
