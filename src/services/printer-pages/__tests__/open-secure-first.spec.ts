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

const { cancelNearbyRetry, installPrinterPages, noteOpenStarted, openPrinterAt, printerPagesState, slugForInstance } = await import('..')

const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }
const onPage = (slug: string | null) => { router.currentRoute.params = slug ? { printer: slug } : {} }

const NEWT = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const openers = { activateLocalPrinter: vi.fn(), activateCloudPrinter: vi.fn() }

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

  it('does nothing after the printer was removed', async () => {
    await late()
    cancelNearbyRetry(slug())
    await land()
    expect(inPlace.connect).not.toHaveBeenCalled()
  })

  it('two opens of the same printer leave one watcher and at most one open', async () => {
    discoveryState.cloud = []
    discoveryState.cloudChecked = true
    onPage(slug())
    await openPrinterAt(slug())
    await openPrinterAt(slug())
    await land()
    expect(inPlace.connect).toHaveBeenCalledTimes(1)
  })
})
