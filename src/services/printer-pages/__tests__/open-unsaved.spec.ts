/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12801: an address nobody here knows, looked up in the service's list of this network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'

const session = vi.hoisted(() => ({ on: false, unknown: false }))
vi.mock('@/services/muon-cloud/centralLogin', async orig => ({ ...(await orig<object>()), sessionUnknown: () => session.unknown && !session.on }))
vi.mock('@/services/muon-cloud/api', async orig => ({ ...(await orig<object>()), hasSession: () => session.on }))

// The list's answer is still on its way for as long as a test says so.
vi.mock('@/services/muon-cloud/discovery', async orig => ({ ...(await orig<object>()), refreshCloudNearby: vi.fn(() => new Promise<void>(() => {})) }))

const { installPrinterPages, noteOpenStarted, openChosen, openPrinterAt, pageForPrinter, pageOf, printerPagesState, resolveSlug, unsavedFor } = await import('..')

const MINE = 'aaaa'.repeat(16)
const OTHER = 'bbbb'.repeat(16)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const SLUG = 'newt-ead9'

const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: vi.fn(), permissionLine: () => null, openFailureLine: () => null, connectByAddress: vi.fn(), directFailure: () => null }
}
const router = { afterEach: vi.fn(), currentRoute: { params: { printer: SLUG } as Record<string, string> } }
const row = (id: string, name = 'Newt ead9', secureName: string | null = NAME) =>
  ({ printerId: id, name, model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName })
const account = (name = 'Newt ead9') => {
  cloudState.printers = [{ id: MINE, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: false, online_since: null }] as never
  cloudState.account = { id: 'me' } as never
  cloudState.printersAsOf = 1
  cloudState.ready = true
}
const asked = () => openers.secure.connectInPlace.mock.calls.map(c => c[0].printerId)

beforeEach(() => {
  // Ends what the last test left watching for the list or the account.
  noteOpenStarted()
  session.on = false
  session.unknown = false
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone) Version/18.0 Safari/605.1.15' })
  openers.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  openers.secure.connectInPlace.mockReset().mockResolvedValue({ ok: true })
  installPrinterPages(router as unknown as VueRouter, openers)
  store.state.config.instances = []
  store.state.config.apiUrl = ''
  cloudState.printers = []
  cloudState.ready = false
  cloudState.account = null
  cloudState.printersAsOf = 0
  discoveryState.cloudChecked = true
  discoveryState.cloud = [row(OTHER)]
  printerPagesState.notOpened = null
  printerPagesState.reason = null
})

afterEach(() => {
  discoveryState.cloud = []
  vi.useRealTimers()
})

describe('signed in', () => {
  beforeEach(() => { session.on = true })

  it('waits for the account: my own printer is opened, not a namesake the list brought first', async () => {
    const opened = openPrinterAt(SLUG)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    account()
    await opened
    expect(asked()).not.toContain(OTHER)
    expect(openers.activateCloudPrinter.mock.calls.length + asked().filter(id => id === MINE).length).toBeGreaterThan(0)
  })

  it('the account answering first opens it while the list is still being waited for', async () => {
    discoveryState.cloudChecked = false
    discoveryState.cloud = []
    const looking = openPrinterAt(SLUG)
    await new Promise(resolve => setTimeout(resolve, 20))
    account()
    await expect(openPrinterAt(SLUG)).resolves.toBe(true)
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(MINE, expect.any(Function))
    discoveryState.cloudChecked = true
    await looking
  })

  it('the account staying unknown: a choice, nothing opened, and the stop has no target', async () => {
    vi.useFakeTimers()
    const opened = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(6000)
    await expect(opened).resolves.toBe(false)
    expect(printerPagesState.choices?.rows).toHaveLength(1)
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    expect(unsavedFor(SLUG)).toBeNull()
  })
})

describe('two printers with one page address, each picked by its key (KAN-13799)', () => {
  const SAVED = 'cccc'.repeat(16)
  const at = 'maple-5e5e'
  const press = (id: string) => pageForPrinter({ id, name: 'Maple 5e5e', instance: null })

  beforeEach(() => {
    router.currentRoute.params = { printer: at }
    discoveryState.cloud = [row(OTHER, 'Maple 5e5e')]
    openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
    store.state.config.instances = [{ name: 'Maple 5e5e', apiUrl: 'https://maple.muonlan.net', socketUrl: 'wss://maple.muonlan.net/websocket', active: false, endpointId: SAVED, mdnsHost: 'muon-maple-5e5e.local' }]
  })
  afterEach(() => { router.currentRoute.params = { printer: SLUG } })

  it('the page and its stop are for the one that was pressed, each time', async () => {
    // Both go by this address.
    expect(resolveSlug(at)).toMatchObject({ kind: 'local', instance: { endpointId: SAVED } })

    expect(press(OTHER)).toBe(at)
    await openPrinterAt(at)
    expect(asked()).toEqual([OTHER])
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    expect(resolveSlug(at)).toBeNull()
    expect(unsavedFor(at)?.id).toBe(OTHER)

    expect(press(SAVED)).toBe(at)
    expect(resolveSlug(at)).toMatchObject({ kind: 'local', instance: { endpointId: SAVED } })

    expect(press(OTHER)).toBe(at)
    expect(resolveSlug(at)).toBeNull()
    expect(unsavedFor(at)?.id).toBe(OTHER)
  })

  it('what was pressed stays open when the account brings a printer of its own with the same address', async () => {
    store.state.config.instances = []
    expect(press(OTHER)).toBe(at)
    await openPrinterAt(at)
    openers.secure.connectInPlace.mockClear()
    session.on = true
    account()
    cloudState.printers = [{ ...cloudState.printers[0], name: 'Maple 5e5e' }]
    await openPrinterAt(at)
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    expect(asked()).not.toContain(MINE)
    expect(unsavedFor(at)?.id).toBe(OTHER)
    // Pressing the account's own opens that one.
    expect(press(MINE)).toBe(at)
    expect(resolveSlug(at)).toMatchObject({ kind: 'cloud', printerId: MINE })
  })

  it('saved here and in the account, two printers: the first press already opens the one that was pressed', () => {
    session.on = true
    account()
    cloudState.printers = [{ ...cloudState.printers[0], name: 'Maple 5e5e' }]
    expect(press(SAVED)).toBe(at)
    expect(resolveSlug(at)).toMatchObject({ kind: 'local', instance: { endpointId: SAVED } })
    expect(press(MINE)).toBe(at)
    expect(resolveSlug(at)).toMatchObject({ kind: 'cloud', printerId: MINE })
  })

  it('a pick is for the page it was made for: reached another way later, the address is the saved one again', () => {
    const landed = router.afterEach.mock.calls[router.afterEach.mock.calls.length - 1][0] as (to: unknown, from?: unknown) => void
    const page = (printer?: string) => ({ params: { printer } })
    press(OTHER)
    landed(page(at), page())
    expect(unsavedFor(at)?.id).toBe(OTHER)
    // Another page of the same printer.
    landed(page(at), page(at))
    expect(resolveSlug(at)).toBeNull()
    // Away, and back by the switcher or a print's list of printers.
    landed(page(), page(at))
    landed(page(at), page())
    expect(resolveSlug(at)).toMatchObject({ kind: 'local', instance: { endpointId: SAVED } })
  })

  it('one opened by an address that was typed in is not an earlier pick', () => {
    press(OTHER)
    const typed = { name: 'Maple 5e5e', apiUrl: 'http://192.168.1.77', socketUrl: 'ws://192.168.1.77/websocket', active: false, mdnsHost: 'muon-maple-5e5e.local' }
    store.state.config.instances = []
    expect(pageForPrinter({ id: null, name: 'Maple 5e5e', instance: typed })).toBe(at)
    expect(resolveSlug(at)).toMatchObject({ kind: 'local', instance: { apiUrl: 'http://192.168.1.77' } })
    printerPagesState.typed = null
  })
})

describe('a pick whose page is not reached at once, or not at all (KAN-13809)', () => {
  const SAVED = 'cccc'.repeat(16)
  const at = 'maple-5e5e'
  const other = { id: OTHER, name: 'Maple 5e5e', instance: null }
  const older = { kind: 'local', instance: { endpointId: SAVED } }
  const landed = (to: unknown, from: unknown) => router.afterEach.mock.calls[router.afterEach.mock.calls.length - 1][0](to, from)
  const list = { name: 'Printers', params: {} }
  const login = { name: 'Login', params: {} }
  const page = { name: 'Printer', params: { printer: at } }
  /** As the router says why a push came to nothing: 2 sent on to another page, 8 another one was gone to. */
  const failure = (type: number) => Object.assign(new Error('Not reached'), { _isRouter: true, type })

  beforeEach(() => {
    router.currentRoute.params = {}
    discoveryState.cloud = [row(OTHER, 'Maple 5e5e')]
    openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
    store.state.config.instances = [{ name: 'Maple 5e5e', apiUrl: 'https://maple.muonlan.net', socketUrl: 'wss://maple.muonlan.net/websocket', active: false, endpointId: SAVED, mdnsHost: 'muon-maple-5e5e.local' }]
    // Nobody is picked yet, whatever a test before left.
    landed(list, page)
    landed(page, list)
    landed(list, page)
  })
  afterEach(() => { router.currentRoute.params = { printer: SLUG } })

  it('a sign-in on the way keeps it, and any other page ends it', () => {
    pageForPrinter(other)
    landed(login, list)
    landed(page, login)
    expect(resolveSlug(at)).toBeNull()
    expect(unsavedFor(at)?.id).toBe(OTHER)

    pageForPrinter(other)
    landed(login, page)
    landed(list, login)
    landed(page, list)
    expect(resolveSlug(at)).toMatchObject(older)
  })

  it('nothing is picked before the page is gone to, nor where it was not reached', () => {
    const to = pageOf(other)
    expect(to.slug).toBe(at)
    expect(resolveSlug(at)).toMatchObject(older)
    to.take()
    expect(resolveSlug(at)).toBeNull()
    // Sent on to a sign-in: still on the way.
    to.missed(failure(2))
    expect(resolveSlug(at)).toBeNull()
    to.missed(failure(8))
    expect(resolveSlug(at)).toMatchObject(older)
  })

  it('a press that came to nothing does not take back the one after it', () => {
    const first = pageOf(other)
    first.take()
    pageForPrinter(other)
    first.missed(failure(8))
    landed(page, list)
    expect(unsavedFor(at)?.id).toBe(OTHER)
    expect(resolveSlug(at)).toBeNull()
  })

  it('picked on its own page, it ends with that page', async () => {
    router.currentRoute.params = { printer: at }
    await openChosen(at, OTHER)
    router.currentRoute.params = {}
    landed(login, page)
    landed(page, login)
    expect(resolveSlug(at)).toMatchObject(older)
  })
})

describe('an account request that failed', () => {
  it('is an unknown account: a choice, not a namesake opened', async () => {
    session.on = true
    cloudState.ready = true
    // The answer may come from a lookup already watching for news: what counts is what is on the screen.
    await openPrinterAt(SLUG)
    await vi.waitFor(() => expect(printerPagesState.choices?.rows).toHaveLength(1))
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
  })
})

describe('a chosen printer', () => {
  it('is the only one opened under that address, and the stop’s, also once it has left the list', async () => {
    discoveryState.cloud = [row(MINE), row(OTHER)]
    await openPrinterAt(SLUG)
    openers.secure.connectInPlace.mockResolvedValue({ ok: false, why: 'unreachable' })
    await openChosen(SLUG, MINE)
    expect(unsavedFor(SLUG)?.id).toBe(MINE)
    discoveryState.cloud = [row(OTHER)]
    openers.secure.connectInPlace.mockClear()
    await openPrinterAt(SLUG)
    expect(asked()).not.toContain(OTHER)
    expect(printerPagesState.missing).toBe(SLUG)
    expect(unsavedFor(SLUG)?.id).toBe(MINE)
  })
})

describe('nothing opened and nothing said', () => {
  it.each([['no certificate', null], ['one that refuses this browser', NAME]])('%s: it says it did not open', async (_what, secureName) => {
    openers.secure.connectInPlace.mockRejectedValue({ status: 401 })
    discoveryState.cloud = [row('cccc'.repeat(16), 'Sloe b26d', secureName)]
    router.currentRoute.params = { printer: 'sloe-b26d' }
    await openPrinterAt('sloe-b26d').catch(() => {})
    expect(printerPagesState.notOpened?.line ?? (printerPagesState.refused && 'refused')).toBeTruthy()
    router.currentRoute.params = { printer: SLUG }
  })
})

describe('a name of several words', () => {
  it('is found by its address', async () => {
    discoveryState.cloud = [row(OTHER, 'Living Room e5ca')]
    router.currentRoute.params = { printer: 'living-room-e5ca' }
    await expect(openPrinterAt('living-room-e5ca')).resolves.toBe(true)
    router.currentRoute.params = { printer: SLUG }
  })
})

describe('while it is not known whether somebody is signed in (KAN-13799)', () => {
  const soon = () => new Promise(resolve => setTimeout(resolve, 20))
  // An address of its own: a printer picked for one stays picked for the tab, and the tests above picked one.
  const SLUG = 'hazel-1234'
  beforeEach(() => {
    session.unknown = true
    router.currentRoute.params = { printer: SLUG }
    discoveryState.cloud = [row(OTHER, 'Hazel 1234')]
  })
  afterEach(() => { router.currentRoute.params = { printer: 'newt-ead9' } })

  it('says it is looking and opens nothing by the name; then my own printer, never the namesake', async () => {
    const opened = openPrinterAt(SLUG)
    await soon()
    expect(printerPagesState.looking).toBe(SLUG)
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    session.on = true
    account('Hazel 1234')
    await opened
    expect(asked()).not.toContain(OTHER)
    expect(openers.activateCloudPrinter.mock.calls.length + asked().filter(id => id === MINE).length).toBeGreaterThan(0)
  })

  it('signed in, but the printers of the account not there yet: still not the namesake', async () => {
    const opened = openPrinterAt(SLUG)
    await soon()
    session.on = true
    session.unknown = false
    cloudState.ready = true
    await opened
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    expect(printerPagesState.choices?.rows).toHaveLength(1)
  })

  it('signed out for certain: the one printer of that name opens the moment that is known', async () => {
    const opened = openPrinterAt(SLUG)
    await soon()
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
    session.unknown = false
    cloudState.ready = true
    await expect(opened).resolves.toBe(true)
    expect(asked()).toEqual([OTHER])
  })

  it('no answer within the time limit: the one that was found is offered, not opened', async () => {
    vi.useFakeTimers()
    const opened = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(4900)
    expect(printerPagesState.looking).toBe(SLUG)
    await vi.advanceTimersByTimeAsync(1100)
    await expect(opened).resolves.toBe(false)
    expect(printerPagesState.choices?.rows.map(r => r.printerId)).toEqual([OTHER])
    expect(openers.secure.connectInPlace).not.toHaveBeenCalled()
  })

  it('a printer saved here opens at once, by its key: nobody waits for accounts on their own network', async () => {
    vi.useFakeTimers()
    store.state.config.instances = [{ name: 'Hazel 1234', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true, endpointId: MINE }] as never
    const opened = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(0)
    expect(asked()).toEqual([MINE])
    await expect(opened).resolves.toBe(true)
  })

  it('one that was picked opens at once, by its key, once the list has it', async () => {
    vi.useFakeTimers()
    router.currentRoute.params = { printer: 'maple-5e5e' }
    discoveryState.cloud = [row(OTHER, 'Maple 5e5e'), row(MINE, 'Maple 5e5e')]
    const opened = openChosen('maple-5e5e', OTHER)
    await vi.advanceTimersByTimeAsync(0)
    expect(asked()).toEqual([OTHER])
    await expect(opened).resolves.toBe(true)
  })

  it('picked, but the list not there yet, as after a reload: the list is waited for, not "not found"', async () => {
    router.currentRoute.params = { printer: 'teak-1a1a' }
    discoveryState.cloudChecked = false
    discoveryState.cloud = []
    const opened = openChosen('teak-1a1a', OTHER)
    await soon()
    expect(printerPagesState.looking).toBe('teak-1a1a')
    expect(printerPagesState.missing).toBeNull()
    discoveryState.cloud = [row(OTHER, 'Teak 1a1a')]
    discoveryState.cloudChecked = true
    session.unknown = false
    cloudState.ready = true
    await opened
    expect(asked()).toEqual([OTHER])
  })

  it('what was pressed stays open when the account brings a printer of its own with the same address', async () => {
    const at = 'cedar-9c9c'
    router.currentRoute.params = { printer: at }
    discoveryState.cloud = [row(OTHER, 'Cedar 9c9c')]
    await openChosen(at, OTHER)
    openers.secure.connectInPlace.mockClear()
    // The account's list arrives, and the page opens again by itself.
    session.on = true
    account('Cedar 9c9c')
    await openPrinterAt(at)
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    expect(asked()).not.toContain(MINE)
    // The page and its stop are for the one that was pressed.
    expect(resolveSlug(at)).toBeNull()
    expect(unsavedFor(at)?.id).toBe(OTHER)
    // Pressing the account's own opens that one.
    expect(pageForPrinter({ id: MINE, name: 'Cedar 9c9c', instance: null })).toBe(at)
    await openPrinterAt(at)
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(MINE, expect.any(Function))
  })

  it('a stop is answered at once: no namesake for its target, and the one that was chosen', () => {
    expect(unsavedFor(SLUG)).toBeNull()
    openChosen(SLUG, OTHER).catch(() => {})
    expect(unsavedFor(SLUG)?.id).toBe(OTHER)
  })
})

describe('signed out for certain', () => {
  it('asked again while the list is still out, the page goes on saying that it looks (KAN-13770)', async () => {
    const SLUG = 'rowan-4b4b'
    router.currentRoute.params = { printer: SLUG }
    discoveryState.cloudChecked = false
    discoveryState.cloud = []
    vi.useFakeTimers()
    const first = openPrinterAt(SLUG)
    // In the same tick, as when the account is restored before the first page change ends.
    const second = openPrinterAt(SLUG)
    expect(printerPagesState.looking).toBe(SLUG)
    await expect(second).resolves.toBe(true)
    await vi.advanceTimersByTimeAsync(4900)
    expect(printerPagesState.looking).toBe(SLUG)
    expect(printerPagesState.missing).toBeNull()
    discoveryState.cloud = [row(OTHER, 'Rowan 4b4b')]
    discoveryState.cloudChecked = true
    await expect(first).resolves.toBe(true)
    expect(asked()).toEqual([OTHER])
    expect(printerPagesState.looking).toBeNull()
    router.currentRoute.params = { printer: 'newt-ead9' }
  })

  it('left for another printer and come back to while the list is out: it is searched for afresh (KAN-13770)', async () => {
    const SLUG = 'rowan-5c5c'
    router.currentRoute.params = { printer: SLUG }
    discoveryState.cloudChecked = false
    discoveryState.cloud = []
    vi.useFakeTimers()
    const first = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(2000)
    // Another printer is opened meanwhile.
    noteOpenStarted()
    const second = openPrinterAt(SLUG)
    // The first search's time runs out: it ends without a word, and without the later one's line.
    await vi.advanceTimersByTimeAsync(3500)
    await expect(first).resolves.toBe(false)
    expect(printerPagesState.looking).toBe(SLUG)
    expect(printerPagesState.missing).toBeNull()
    discoveryState.cloud = [row(OTHER, 'Rowan 5c5c')]
    discoveryState.cloudChecked = true
    await expect(second).resolves.toBe(true)
    expect(asked()).toEqual([OTHER])
    router.currentRoute.params = { printer: 'newt-ead9' }
  })

  it('opens the one listed printer without waiting for anything', async () => {
    const SLUG = 'sloe-77aa'
    router.currentRoute.params = { printer: SLUG }
    discoveryState.cloud = [row(OTHER, 'Sloe 77aa')]
    vi.useFakeTimers()
    cloudState.ready = false
    const opened = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(0)
    expect(asked()).toEqual([OTHER])
    await expect(opened).resolves.toBe(true)
    router.currentRoute.params = { printer: 'newt-ead9' }
  })
})
