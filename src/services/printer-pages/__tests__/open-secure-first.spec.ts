/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9478: from the page address, a printer the service puts beside this browser opens over its secure name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'

const inPlace = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock('@/services/muon-cloud/connect-in-place', async (orig) => ({ ...(await orig<object>()), connectInPlace: inPlace.connect }))

const { installPrinterPages, noteOpenStarted, openPrinterAt, pendingNearbyRetries, printerPagesState, retryOverSecureName, slugForInstance } = await import('..')
const { default: PrinterEntriesMixin } = await import('@/mixins/printer-entries')

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }
const onPage = (slug: string | null) => { router.currentRoute.params = slug ? { printer: slug } : {} }

const NEWT = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const real = await import('@/services/muon-cloud/connect-in-place')
const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: inPlace.connect, permissionLine: real.permissionLine, openFailureLine: real.openFailureLine }
}

const stale = (extra: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl: 'http://10.9.9.9', socketUrl: 'ws://10.9.9.9/websocket', active: true, endpointId: NEWT, ...extra })

function beside (secureName: string | null) {
  discoveryState.cloud = [{ printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName }]
}

beforeEach(() => {
  openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
  openers.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  inPlace.connect.mockReset().mockResolvedValue({ ok: true })
  installPrinterPages(router as unknown as VueRouter, openers)
  onPage(null)
  store.state.config.instances = [stale({ active: false })]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  printerPagesState.reason = null
  discoveryState.cloudChecked = true
})
afterEach(() => {
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
  store.state.config.instances = []
  localStorage.clear()
})

describe('openPrinterAt on the https page', () => {
  it('shows a refusal on a saved printer link and clears it on retry', async () => {
    beside(NAME)
    const slug = slugForInstance(stale())
    inPlace.connect.mockRejectedValueOnce({ status: 403 })
    await expect(openPrinterAt(slug)).resolves.toBe(false)
    expect(printerPagesState.refused).toEqual({ slug, printerId: NEWT })
    await openPrinterAt(slug)
    expect(printerPagesState.refused).toBeNull()
  })

  it('opens a saved printer with a stale http address in place over the nearby secure name', async () => {
    beside(NAME)
    const slug = slugForInstance(stale())
    await expect(openPrinterAt(slug)).resolves.toBe(true)
    expect(inPlace.connect).toHaveBeenCalledWith(expect.objectContaining({ name: NAME, endpointId: NEWT }))
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('waits for the nearby list of the service before it decides (a slow service)', async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    const opened = openPrinterAt(slugForInstance(stale()))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(inPlace.connect).not.toHaveBeenCalled()
    beside(NAME)
    discoveryState.cloudChecked = true
    await expect(opened).resolves.toBe(true)
    expect(inPlace.connect).toHaveBeenCalledWith(expect.objectContaining({ name: NAME }))
  })

  it('a list that lands after the wait, with a secure name, retries once over it', async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = true
    onPage(slugForInstance(stale()))
    await expect(openPrinterAt(slugForInstance(stale()))).resolves.toBe(false)
    expect(inPlace.connect).not.toHaveBeenCalled()
    beside(NAME)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(inPlace.connect).toHaveBeenCalledTimes(1)
  })

  it('still refuses the stale http address when the service has no secure name for it', async () => {
    beside(null)
    onPage(slugForInstance(stale()))
    await expect(openPrinterAt(slugForInstance(stale()))).resolves.toBe(false)
    expect(inPlace.connect).not.toHaveBeenCalled()
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    // The page is waiting for a name that may still land: let it, so no watcher outlives the test.
    beside(NAME)
    await new Promise(resolve => setTimeout(resolve, 50))
  })

  it('says why when the name did not answer although the service puts the printer beside this browser', async () => {
    beside(NAME)
    inPlace.connect.mockResolvedValue({ ok: false, why: 'unreachable' })
    await expect(openPrinterAt(slugForInstance(stale()))).resolves.toBe(false)
    expect(printerPagesState.reason).toContain(NAME)
    expect(printerPagesState.reason).toContain('Secure DNS')
  })

  it('opens an account printer over its secure name first, and through Muon3D only when that fails', async () => {
    beside(NAME)
    store.state.config.instances = []
    cloudState.printers = [{ id: NEWT, name: 'Newt ead9', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }] as never
    const { slugForCloudPrinter } = await import('../slug')
    const slug = slugForCloudPrinter({ id: NEWT, name: 'Newt ead9' })
    await expect(openPrinterAt(slug)).resolves.toBe(true)
    expect(inPlace.connect).toHaveBeenCalled()
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()

    inPlace.connect.mockResolvedValue({ ok: false, why: 'unreachable' })
    await openPrinterAt(slug + '')
    // Not active yet either way: the relay is the fall-back.
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(NEWT)
  })
})

describe('the late-list retry is tied to the page that started it', () => {
  const slug = () => slugForInstance(stale())
  const late = async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = true
    onPage(slug())
    await expect(openPrinterAt(slug())).resolves.toBe(false)
  }
  const land = async () => {
    beside(NAME)
    await new Promise(resolve => setTimeout(resolve, 50))
  }

  it('shows a refusal from a secure name discovered after the page opened', async () => {
    await late()
    inPlace.connect.mockRejectedValueOnce({ status: 403 })
    await land()
    expect(printerPagesState.refused).toEqual({ slug: slug(), printerId: NEWT })
  })

  it('opens once when the page is still on the printer', async () => {
    await late()
    await land()
    expect(inPlace.connect).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the person opened another printer since (the page moved)', async () => {
    await late()
    onPage('other-1234')
    await land()
    expect(inPlace.connect).not.toHaveBeenCalled()
  })

  it('does nothing when another open started since, even if the page is still on the slug', async () => {
    await late()
    noteOpenStarted()
    await land()
    expect(inPlace.connect).not.toHaveBeenCalled()
  })

  it('does nothing after the printer was removed through the real remove()', async () => {
    await late()
    await removeThroughMixin()
    await land()
    expect(inPlace.connect).not.toHaveBeenCalled()
  })

  it('two opens of the same printer leave one watcher and at most one open', async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = true
    onPage(slug())
    await openPrinterAt(slug())
    await openPrinterAt(slug())
    expect(pendingNearbyRetries()).toBe(1)
    await land()
    expect(inPlace.connect).toHaveBeenCalledTimes(1)
    expect(pendingNearbyRetries()).toBe(0)
  })
})

/** The real remove() of the printer-entries mixin, for the saved entry. */
async function removeThroughMixin () {
  const dispatch = vi.fn().mockResolvedValue(undefined)
  const entry = { saved: [stale({ active: false })], active: undefined }
  await methods.remove.call({ $store: { dispatch, state: { config: { apiUrl: '' } } }, $router: { push: vi.fn(() => Promise.resolve()) } }, entry)
  return dispatch
}

/** The list opening another printer: the real run() of the mixin. */
async function listOpen () {
  await methods.run.call({ busyKey: null, afterOpen: vi.fn(), notice: '' }, 'cloud:other', async () => true)
}

describe('an open that is waiting does not undo what the person did in the meantime', () => {
  const slug = () => slugForInstance(stale())
  const start = () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    onPage(slug())
    return openPrinterAt(slug())
  }
  const listLands = () => {
    beside(NAME)
    discoveryState.cloudChecked = true
  }

  it('a list open during the nearby wait wins: nothing connects', async () => {
    const opened = start()
    await new Promise(resolve => setTimeout(resolve, 20))
    await listOpen()
    listLands()
    await expect(opened).resolves.toBe(false)
    expect(inPlace.connect).not.toHaveBeenCalled()
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('a Remove during the nearby wait wins: nothing connects', async () => {
    const opened = start()
    await new Promise(resolve => setTimeout(resolve, 20))
    await removeThroughMixin()
    listLands()
    await expect(opened).resolves.toBe(false)
    expect(inPlace.connect).not.toHaveBeenCalled()
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  /** A connect whose probe is still running; it activates only if its page is still current, as the real one does. */
  function slowProbe () {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    inPlace.connect.mockImplementationOnce(async (o: { isCurrent?: () => boolean }) => {
      await gate
      if (o.isCurrent && !o.isCurrent()) return { ok: false, why: 'stale' }
      await openers.activateLocalPrinter()
      return { ok: true }
    })
    return release
  }

  it('a list open during the probe wins: the stale printer is never activated', async () => {
    beside(NAME)
    onPage(slug())
    const release = slowProbe()
    const opened = openPrinterAt(slug())
    await new Promise(resolve => setTimeout(resolve, 20))
    await listOpen()
    release()
    await expect(opened).resolves.toBe(false)
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.reason).toBeNull()
  })

  it('a Remove during the probe wins: the removed printer is never activated', async () => {
    beside(NAME)
    onPage(slug())
    const release = slowProbe()
    const opened = openPrinterAt(slug())
    await new Promise(resolve => setTimeout(resolve, 20))
    await removeThroughMixin()
    release()
    await expect(opened).resolves.toBe(false)
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('with nothing in between, the probe goes on to activate once', async () => {
    beside(NAME)
    onPage(slug())
    const release = slowProbe()
    const opened = openPrinterAt(slug())
    release()
    await expect(opened).resolves.toBe(true)
    expect(openers.activateLocalPrinter).toHaveBeenCalledTimes(1)
  })
})

describe('a stale open leaves no trace for the newer one', () => {
  const slug = () => slugForInstance(stale())
  function gatedConnect () {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    inPlace.connect.mockImplementationOnce(async (o: { isCurrent?: () => boolean }) => {
      await gate
      if (o.isCurrent && !o.isCurrent()) return { ok: false, why: 'stale' }
      await openers.activateLocalPrinter()
      return { ok: true }
    })
    return release
  }

  it('the late-list watcher going stale after the probe never activates the printer', async () => {
    discoveryState.cloud = []
    onPage(slug())
    await openPrinterAt(slug())
    const release = gatedConnect()
    beside(NAME)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(inPlace.connect).toHaveBeenCalledTimes(1)
    noteOpenStarted()
    release()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.reason).toBeNull()
  })

  it('an account printer: a list open before the relay fallback means the relay is not opened', async () => {
    beside(NAME)
    store.state.config.instances = []
    cloudState.printers = [{ id: NEWT, name: 'Newt ead9', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }] as never
    const { slugForCloudPrinter } = await import('../slug')
    const cloudSlug = slugForCloudPrinter({ id: NEWT, name: 'Newt ead9' })
    onPage(cloudSlug)
    inPlace.connect.mockImplementationOnce(async () => {
      noteOpenStarted()
      return { ok: false, why: 'unreachable' }
    })
    await expect(openPrinterAt(cloudSlug)).resolves.toBe(false)
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
  })

  it('the old open does not wipe the line a newer open set', async () => {
    beside(NAME)
    onPage(slug())
    const release = gatedConnect()
    const first = openPrinterAt(slug())
    await new Promise(resolve => setTimeout(resolve, 20))
    inPlace.connect.mockResolvedValueOnce({ ok: false, why: 'unreachable' })
    await expect(retryOverSecureName(stale())).resolves.toBe(false)
    const newer = printerPagesState.reason
    expect(newer).toContain(NAME)
    release()
    await expect(first).resolves.toBe(false)
    expect(printerPagesState.reason).toBe(newer)
  })

  it('retryOverSecureName reports stale when a list open came during its wait', async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    const retry = retryOverSecureName(stale())
    await new Promise(resolve => setTimeout(resolve, 20))
    noteOpenStarted()
    beside(NAME)
    discoveryState.cloudChecked = true
    await expect(retry).resolves.toBe('stale')
    expect(inPlace.connect).not.toHaveBeenCalled()
  })
})
