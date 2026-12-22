/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628, second review: what Control does around the WebTransport route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { getters } from '@/store/config/getters'
import { printerIdentity } from '@/services/printer-identity'
import { localSession } from '@/services/muon-cloud/local-session'
import { WT_API_URL } from '@/services/muon-cloud/origin'
import * as activate from '@/services/muon-cloud/activate'
import * as lan from '@/services/muon-cloud/wt-route'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { resolveCameraUrl } from '@/services/camera/secure-url'
import { nearbyOnlyBySlug } from '@/services/printer-pages'
import { slugForMdnsHost } from '@/services/printer-pages/slug'

const H = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
const wt = { port: 7128, cert_hashes: [H] }
const row = (printerId: string, over: Record<string, unknown> = {}) =>
  ({ printerId, name: 'Elm 0a1b', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt, ...over }) as never

beforeEach(() => {
  lan.forgetLanMemory()
  localStorage.clear()
  localSession.instance = null
  discoveryState.cloud = []
  Object.assign(window, { WebTransport: class {} })
})
afterEach(() => {
  delete (window as any).WebTransport
  localSession.instance = null
  vi.restoreAllMocks()
})

describe('1. which printer this is', () => {
  const on = (id: string) => {
    localSession.instance = { name: id, apiUrl: WT_API_URL, socketUrl: 'x', active: true, endpointId: id }
    const state = { apiUrl: WT_API_URL, instances: [] }
    const current = (getters as any).getCurrentInstance(state)
    return printerIdentity({ state: { config: { apiUrl: WT_API_URL } }, getters: { 'config/getCurrentInstance': current } }, null)
  }

  it('is the live session\'s id, so a file queued for one printer never prints on the next', () => {
    expect(on('aa')).toBe('endpoint:aa')
    expect(on('bb')).toBe('endpoint:bb')
  })
})

describe('2. the network coming back', () => {
  it('never dials a remembered address: the session gets its own socket back', () => {
    const socket = { retryPending: false, connect: vi.fn(), retryNow: vi.fn(), overTransport: true }
    ;(App as any).options.methods.reconnectPrinter.call({ $socket: socket, $store: { state: { config: { apiUrl: WT_API_URL } } }, cloudPrinter: null })
    expect(socket.connect).not.toHaveBeenCalled()
  })
})

describe('3. consent to the unencrypted way', () => {
  it('is a choice the person made, not a fallback the browser remembered', async () => {
    discoveryState.cloud = [row('p1')]
    localStorage.setItem('muonByAddress', JSON.stringify({ p1: '192.168.1.20' }))
    expect(await lan.plainBarred('p1', { available: async () => true, dial: vi.fn() as never })).toBe(true)
    lan.allowPlain('p1')
    expect(await lan.plainBarred('p1', { available: async () => true, dial: vi.fn() as never })).toBe(false)
  })
})

describe('5. the browser still asking about the local network', () => {
  it('does not run the dial\'s clock until it is answered', async () => {
    vi.useFakeTimers()
    let answered = false
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: answered ? 'granted' : 'prompt' }) } })
    const relay = { closed: false, close: vi.fn(), openWebSocket: vi.fn(), fetch: vi.fn(async () => new Response('{}')) }
    const dial = vi.fn(() => new Promise<typeof relay>(resolve => setTimeout(() => resolve(relay), 20_000)))
    let session: unknown = 'pending'
    lan.dialLanPrinter('p1', { addrs: ['192.168.1.20'], wt }, { available: async () => true, dial: dial as never }, { asks: true })
      .then(s => { session = s })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(session).toBe('pending')
    answered = true
    await vi.advanceTimersByTimeAsync(6_000)
    expect(session).not.toBeNull()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
})

describe('8. a name two printers share', () => {
  it('opens neither by address, also when only one offers the route', () => {
    const slug = slugForMdnsHost('muon-elm-0a1b.local')!
    discoveryState.cloud = [row('p1')]
    expect(nearbyOnlyBySlug(slug)?.printerId).toBe('p1')
    discoveryState.cloud = [row('hostile'), row('mine', { wt: null, access: 'locked', localAddrs: [] })]
    expect(nearbyOnlyBySlug(slug)).toBeNull()
  })
})

describe('7. a camera over this route', () => {
  it('says it needs another connection rather than loading an address that does not exist', () => {
    const camera = resolveCameraUrl('/webcam/?action=stream', { pageUrl: 'https://control.muon3d.com/', apiUrl: WT_API_URL })
    expect(camera.blocked).toBe(true)
  })
})

describe('6. an open that hangs', () => {
  it('has a time limit', () => {
    expect(activate.LAN_OPEN_TIMEOUT_MS).toBe(45_000)
  })
})
