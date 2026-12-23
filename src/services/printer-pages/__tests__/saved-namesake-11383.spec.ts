/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-11383: the page of a saved printer that is not here, while a printer with its name and another identity is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'

vi.mock('@/services/muon-cloud/discovery', async orig => ({ ...(await orig<object>()), refreshCloudNearby: vi.fn(() => new Promise<void>(() => {})) }))

const { installPrinterPages, learnActiveIdentity, noteOpenStarted, openChosen, openedAs, openPrinterAt, preferSavedPrinterFor, printerPagesState, rememberOpenedAs, resolveSlug, unsavedFor } = await import('..')
const { httpClientActions } = await import('@/api/httpClientActions')
const { localSession } = await import('@/services/muon-cloud/local-session')
const { slugForNearby } = await import('../slug')

const OLD = 'a1a1a1a1'.repeat(8)
const NEW = 'b2b2b2b2'.repeat(8)
const THIRD = 'c3c3c3c3'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const SLUG = 'maple-e5ca'

const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: vi.fn(), permissionLine: () => null, openFailureLine: () => null, connectByAddress: vi.fn(), directFailure: () => null }
}
const router = { afterEach: vi.fn(), currentRoute: { params: { printer: SLUG } as Record<string, string> } }
const row = (printerId: string, name = 'Maple', secureName: string | null = NAME) =>
  ({ printerId, name, model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName })
const asked = () => openers.secure.connectInPlace.mock.calls.map(c => c[0].printerId)

beforeEach(() => {
  sessionStorage.clear()
  noteOpenStarted()
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone) Version/18.0 Safari/605.1.15' })
  for (const f of [openers.activateLocalPrinter, openers.activateCloudPrinter]) f.mockReset().mockResolvedValue(undefined)
  openers.secure.connectInPlace.mockReset().mockResolvedValue({ ok: true })
  router.currentRoute.params.printer = SLUG
  installPrinterPages(router as unknown as VueRouter, openers)
  store.state.config.instances = [{ name: 'Maple · E5CA', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: OLD }]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  cloudState.ready = true
  cloudState.account = null
  discoveryState.cloudChecked = true
  discoveryState.cloudAt = Date.now()
  discoveryState.cloud = [row(NEW)]
  discoveryState.found = []
  printerPagesState.notOpened = null
  printerPagesState.choices = null
  printerPagesState.reason = null
})

describe('the saved printer is not here, and one with its name and a new identity is', () => {
  it('says so in plain words and opens nothing by itself', async () => {
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: true, action: 'Open it' })
    expect(printerPagesState.notOpened?.line).toBe(
      "Maple · E5CA isn't on this network. A printer with the same name and a new identity is. This is probably your Maple after a factory reset."
    )
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('never offers to connect without encryption instead of the secure way', async () => {
    await openPrinterAt(SLUG)
    expect(printerPagesState.notOpened?.action).not.toBe('Connect without encryption')
  })

  it('"Open it" opens exactly the nearby printer, by its secure name first', async () => {
    await openPrinterAt(SLUG)
    await expect(openPrinterAt(SLUG, true)).resolves.toBe(true)
    expect(asked()).toEqual([NEW])
    expect(openers.secure.connectInPlace.mock.calls[0][0]).toMatchObject({ printerId: NEW })
    // The old saved entry is untouched.
    expect(store.state.config.instances).toHaveLength(1)
    expect(store.state.config.instances[0]).toMatchObject({ endpointId: OLD, apiUrl: 'http://192.168.2.3' })
  })

  it('the new printer has its own address, and the saved one keeps its own', () => {
    const own = slugForNearby({ id: NEW, name: 'Maple' })
    expect(own).not.toBe(SLUG)
    expect(resolveSlug(SLUG)?.kind).toBe('local')
    expect(unsavedFor(own)?.id).toBe(NEW)
  })

  it('that address opens the new printer, and does not ask about the saved one', async () => {
    await expect(openPrinterAt(slugForNearby({ id: NEW, name: 'Maple' }))).resolves.toBe(true)
    expect(asked()).toEqual([NEW])
  })

  it('a printer with a similar but different name is not offered', async () => {
    discoveryState.cloud = [row(NEW, 'Maple · 1B2C')]
    await openPrinterAt(SLUG)
    expect(printerPagesState.notOpened?.action).not.toBe('Open it')
    expect(printerPagesState.choices).toBeNull()
  })

  it('once the saved printer itself is listed, nothing is offered in its place', async () => {
    discoveryState.cloud = [row(NEW), row(OLD, 'Maple · E5CA')]
    await openPrinterAt(SLUG)
    expect(printerPagesState.notOpened?.action).not.toBe('Open it')
    expect(asked()).not.toContain(NEW)
  })

  it('with two printers of that name, none is guessed: the person is asked, and what they choose is opened', async () => {
    // Another saved printer than the tests above: what was chosen in this tab for one name is not carried to another.
    const slug = 'walnut-0a0a'
    router.currentRoute.params.printer = slug
    store.state.config.instances = [{ name: 'Walnut · 0A0A', apiUrl: 'http://192.168.2.5', socketUrl: 'ws://192.168.2.5/websocket', active: false, endpointId: OLD }]
    discoveryState.cloud = [row(NEW, 'Walnut'), row(THIRD, 'Walnut', null)]
    await expect(openPrinterAt(slug)).resolves.toBe(false)
    expect(printerPagesState.choices?.rows.map(r => r.printerId)).toEqual([NEW, THIRD])
    expect(printerPagesState.choices?.lead).toContain("isn't on this network")
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    await openChosen(slug, NEW)
    expect(asked()).toEqual([NEW])
  })
})

describe('a reload', () => {
  it('reopens the printer that was open under the address, told apart by its id, not the saved one with the same slug', async () => {
    // Another saved printer than the tests above: nothing was chosen for it in this tab.
    const slug = 'cedar-0c0c'
    router.currentRoute.params.printer = slug
    store.state.config.instances = [{ name: 'Cedar · 0C0C', apiUrl: 'http://192.168.2.6', socketUrl: 'ws://192.168.2.6/websocket', active: false, endpointId: OLD }]
    discoveryState.cloud = [row(NEW, 'Cedar')]
    rememberOpenedAs(slug, NEW)
    await expect(openPrinterAt(slug)).resolves.toBe(true)
    expect(asked()).toEqual([NEW])
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toBeNull()
  })

  it('waits for the service to name it, and never falls back to the saved printer meanwhile', async () => {
    rememberOpenedAs(SLUG, NEW)
    discoveryState.cloudChecked = false
    discoveryState.cloud = []
    const opening = openPrinterAt(SLUG)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    discoveryState.cloud = [row(NEW)]
    discoveryState.cloudAt = Date.now()
    discoveryState.cloudChecked = true
    await expect(opening).resolves.toBe(true)
    expect(asked()).toEqual([NEW])
  })

  it('does not start on the saved entry that shares the slug', () => {
    const key = 'saved-instances'
    const entry = { name: 'Maple · E5CA', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: OLD }
    localStorage.setItem(key, JSON.stringify([entry]))
    preferSavedPrinterFor(`/${SLUG}`, key)
    expect(JSON.parse(localStorage.getItem(key)!)[0].active).toBe(true)
    localStorage.setItem(key, JSON.stringify([entry]))
    rememberOpenedAs(SLUG, NEW)
    preferSavedPrinterFor(`/${SLUG}`, key)
    expect(JSON.parse(localStorage.getItem(key)!)[0].active).toBe(false)
  })

  it('is remembered when an unsaved printer is open, and forgotten when the saved one is', async () => {
    const apiUrl = 'http://192.168.1.20'
    store.state.config.apiUrl = apiUrl
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: { name: 'Maple', suffix: 'e5ca', derived_name: 'maple', endpoint_id: NEW } } } as never)
    localSession.instance = { name: 'Maple', apiUrl, socketUrl: 'ws://192.168.1.20/websocket', active: false, temporary: true, endpointId: NEW } as never
    await expect(learnActiveIdentity()).resolves.toBe(SLUG)
    expect(openedAs(SLUG)).toBe(NEW)
    localSession.instance = { name: 'Maple · E5CA', apiUrl, socketUrl: 'ws://192.168.1.20/websocket', active: true, endpointId: OLD } as never
    await learnActiveIdentity()
    expect(openedAs(SLUG)).toBeNull()
    localSession.instance = null
    store.state.config.apiUrl = ''
    vi.restoreAllMocks()
  })
})
