/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9478: Try again on the connecting screen goes over the secure name first when the service's nearby list has one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { localSession } from '@/services/muon-cloud/local-session'
import { noteSeen, seenThere } from '@/services/control/connection-proof'
import { cloudState } from '@/services/muon-cloud/state'
import { activateCloudPrinter } from '@/services/muon-cloud/activate'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { currentOpenGeneration, currentPrinterGeneration } from '@/services/printer-pages/generation'
import { nothingAnswers } from '../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const identity = vi.hoisted(() => ({ verifyLocalIdentity: vi.fn() }))
vi.mock('@/services/muon-cloud/identity-check', async orig => {
  const real = await orig<typeof import('@/services/muon-cloud/identity-check')>()
  identity.verifyLocalIdentity.mockImplementation(real.verifyLocalIdentity)
  return { ...real, ...identity }
})
vi.mock('@/services/muon-cloud/discovery', async orig => ({ ...(await orig<object>()), discoverPrinters: vi.fn(async () => {}) }))
vi.mock('@/services/muon-cloud/activate', async orig => ({ ...(await orig<object>()), activateCloudPrinter: vi.fn() }))

const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)

const inPlace = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: inPlace.connect }))
vi.mock('@/services/secure-origin/hosted', async (orig) => ({ ...(await orig<object>()), mayTrySecureName: () => true }))

const { default: ReconnectMixin } = await import('../reconnect')
const { installPrinterPages, noteOpenStarted } = await import('@/services/printer-pages')
const real = await import('@/services/muon-cloud/connect-in-place')

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (ReconnectMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const NEWT = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const saved: InstanceConfig = { name: 'Newt ead9', apiUrl: 'http://10.9.9.9', socketUrl: 'ws://10.9.9.9/websocket', active: true, endpointId: NEWT }

const relay = vi.fn()
const online = () => {
  cloudState.printers = [{ id: NEWT, name: 'Newt ead9', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }] as never
}

function context () {
  const retryNow = vi.fn()
  const reconnect = vi.fn()
  return { retryNow, reconnect, c: { activeInstance: saved, $socket: { retryPending: true, retryNow }, reconnect } }
}

beforeEach(() => {
  localSession.refused = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  relay.mockReset().mockResolvedValue(undefined)
  installPrinterPages({ afterEach: vi.fn() } as never, {
    activateLocalPrinter: vi.fn(),
    activateCloudPrinter: relay,
    secure: { connectInPlace: inPlace.connect, permissionLine: real.permissionLine, openFailureLine: real.openFailureLine }
  })
  inPlace.connect.mockReset().mockResolvedValue({ ok: true })
  discoveryState.cloudChecked = true
  discoveryState.cloud = []
  store.state.config.instances = [saved]
})

describe('a manual reconnect that finds another printer at the address', () => {
  it.each([['mismatch', false], ['refused', true]] as const)('is noted for the stop only when that printer names itself (%s)', async (verdict, stillSeen) => {
    identity.verifyLocalIdentity.mockResolvedValueOnce({ verdict })
    noteSeen(NEWT, saved.apiUrl)
    await methods.reconnect.call({ activeInstance: saved, $store: store, viaCloud: false, printerName: 'Newt' })
    expect(seenThere(NEWT, saved.apiUrl)).toBe(stillSeen)
  })
})

describe('Try again (tryNow)', () => {
  it('goes over the secure name first when the nearby list has one, and does not touch the socket', async () => {
    discoveryState.cloud = [{ printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    const { c, retryNow, reconnect } = context()
    await methods.tryNow.call(c)
    expect(inPlace.connect).toHaveBeenCalledWith(expect.objectContaining({ name: NAME, endpointId: NEWT }))
    expect(retryNow).not.toHaveBeenCalled()
    expect(reconnect).not.toHaveBeenCalled()
  })

  it('keeps a Muon3D refusal (after the secure name refused anonymously) on screen without retrying a different route', async () => {
    discoveryState.cloud = [{ printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: [], secureName: NAME }]
    online()
    inPlace.connect.mockRejectedValueOnce({ status: 403 })
    let refusedBeforeCloud: unknown = 'unset'
    relay.mockImplementationOnce(async () => {
      refusedBeforeCloud = localSession.refused
      throw Object.assign(new Error('forbidden'), { status: 403 })
    })
    const { c, retryNow, reconnect } = context()
    await methods.tryNow.call(c)
    // The anonymous local 403 sets nothing: the account route is tried first, and only its refusal is shown.
    expect(refusedBeforeCloud).toBeNull()
    expect(relay).toHaveBeenCalledWith(NEWT, expect.any(Function))
    expect(localSession.refused).toEqual({ apiUrl: saved.apiUrl, printerId: NEWT })
    expect(retryNow).not.toHaveBeenCalled()
    expect(reconnect).not.toHaveBeenCalled()
  })

  it('keeps a refusal from a remote reconnect on screen', async () => {
    cloudState.activePrinterId = NEWT
    vi.mocked(activateCloudPrinter).mockRejectedValueOnce({ status: 403 })
    await methods.reconnect.call({ activeInstance: saved, viaCloud: true })
    expect(localSession.refused).toEqual({ apiUrl: saved.apiUrl, printerId: NEWT })
  })

  describe('a 403 from the printer\'s own address (KAN-12536)', () => {
    beforeEach(() => { vi.mocked(activateCloudPrinter).mockReset().mockResolvedValue(undefined) })
    const local = (localRefusal: boolean) => init.appInit.mockResolvedValue({ apiConfig: { socketUrl: '' }, apiConnected: false, apiAuthenticated: true, localRefusal })

    it('tries the account when it holds the printer online, and shows nothing when that opens', async () => {
      online()
      local(true)
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $store: { state: { config: { hostConfig: {} } } } })
      expect(activateCloudPrinter).toHaveBeenCalledWith(NEWT)
      expect(localSession.refused).toBeNull()
    })

    it('shows "no access" only when the account route itself refuses', async () => {
      online()
      local(true)
      vi.mocked(activateCloudPrinter).mockRejectedValueOnce({ status: 403 })
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $store: { state: { config: { hostConfig: {} } } } })
      expect(localSession.refused).toEqual({ apiUrl: saved.apiUrl, printerId: NEWT })
    })

    it('another open during the printer\'s answer: the account route is not tried for the old printer', async () => {
      online()
      init.appInit.mockImplementationOnce(async () => { noteOpenStarted(); return { apiConfig: { socketUrl: '' }, apiConnected: false, apiAuthenticated: true, localRefusal: true } })
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $store: { state: { config: { hostConfig: {} } } } })
      expect(activateCloudPrinter).not.toHaveBeenCalled()
    })

    it('hands appInit the open it belongs to, and does not connect the socket for an open that was replaced (KAN-12618)', async () => {
      const connect = vi.fn()
      init.appInit.mockImplementationOnce(async (_a: unknown, _h: unknown, options: { isCurrent: () => boolean }) => {
        expect(options.isCurrent()).toBe(true)
        noteOpenStarted()
        expect(options.isCurrent()).toBe(false)
        return { apiConfig: { socketUrl: 'ws://x' }, apiConnected: true, apiAuthenticated: true, localRefusal: false }
      })
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $socket: { connect }, $store: { state: { config: { hostConfig: {} } } } })
      expect(connect).not.toHaveBeenCalled()
    })

    it('an account that does not hold it online: nothing says "no access"', async () => {
      local(true)
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $store: { state: { config: { hostConfig: {} } } } })
      expect(activateCloudPrinter).not.toHaveBeenCalled()
      expect(localSession.refused).toBeNull()
    })

    it('a network error (no local refusal) does not touch the account route', async () => {
      online()
      local(false)
      await methods.reconnect.call({ activeInstance: saved, viaCloud: false, $store: { state: { config: { hostConfig: {} } } } })
      expect(activateCloudPrinter).not.toHaveBeenCalled()
      expect(localSession.refused).toBeNull()
    })
  })

  it('cancels an open that waits, and does not count as another printer', async () => {
    const [opens, printers] = [currentOpenGeneration(), currentPrinterGeneration()]
    await methods.tryNow.call({ ...context().c, activeInstance: { ...saved, endpointId: undefined } })
    expect(currentOpenGeneration()).toBeGreaterThan(opens)
    expect(currentPrinterGeneration()).toBe(printers)
    noteOpenStarted()
    expect(currentPrinterGeneration()).toBe(printers + 1)
  })

  it('falls back to the socket retry when the list has no secure name for it', async () => {
    const { c, retryNow } = context()
    await methods.tryNow.call(c)
    expect(inPlace.connect).not.toHaveBeenCalled()
    expect(retryNow).toHaveBeenCalledTimes(1)
  })

  it('a list open during its wait: no socket retry and no reconnect (nothing falls through)', async () => {
    discoveryState.cloudChecked = false
    const { c, retryNow, reconnect } = context()
    const trying = methods.tryNow.call(c)
    await new Promise(resolve => setTimeout(resolve, 20))
    noteOpenStarted()
    discoveryState.cloud = [{ printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    discoveryState.cloudChecked = true
    await trying
    expect(inPlace.connect).not.toHaveBeenCalled()
    expect(retryNow).not.toHaveBeenCalled()
    expect(reconnect).not.toHaveBeenCalled()
  })

  it('a Remove during the probe: the stale result also stops tryNow', async () => {
    discoveryState.cloud = [{ printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    inPlace.connect.mockImplementationOnce(async () => {
      noteOpenStarted()
      return { ok: false, why: 'stale' }
    })
    const { c, retryNow, reconnect } = context()
    await methods.tryNow.call(c)
    expect(retryNow).not.toHaveBeenCalled()
    expect(reconnect).not.toHaveBeenCalled()
  })
})
