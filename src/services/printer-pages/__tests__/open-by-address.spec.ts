/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a printer's own page address, a reload and Try again, for a saved printer that has no secure name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudApi } from '@/services/muon-cloud/api'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { directFailure } from '@/services/muon-cloud/direct-address'
import { allowPlain, forgetPlainMemory, takePress } from '@/services/muon-cloud/plain-choice'

const support = vi.hoisted(() => ({ lna: true, session: true }))
vi.mock('@/services/muon-cloud/api', async (orig) => ({ ...(await orig<object>()), hasSession: () => support.session }))
vi.mock('@/services/muon-cloud/ways-in', async (orig) => ({ ...(await orig<object>()), lnaSupported: () => support.lna }))

const { installPrinterPages, NEARBY_WAIT_PLAIN_MS, openPrinterAt, printerPagesState, retryOverSecureName, slugForInstance } = await import('..')
const { chooseRouteMode } = await import('@/services/muon-cloud/route-choice')

const FERRET = 'fe44'.repeat(16)
const SLUG = 'ferret-80ed'
const router = { afterEach: vi.fn(), currentRoute: { params: { printer: SLUG } } }
const byAddress = vi.fn()
const inPlace = vi.fn()
const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: inPlace, permissionLine: () => null, openFailureLine: () => null, connectByAddress: byAddress, directFailure }
}
const saved = (): InstanceConfig => ({ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: FERRET, mdnsHost: 'muon-ferret-80ed.local' })

beforeEach(() => {
  forgetPlainMemory()
  localStorage.clear()
  support.lna = true
  support.session = true
  sessionStorage.clear()
  byAddress.mockReset().mockResolvedValue({ ok: true, host: '192.168.137.177' })
  openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
  openers.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  installPrinterPages(router as unknown as VueRouter, openers)
  inPlace.mockReset().mockResolvedValue({ ok: false, why: 'unreachable' })
  cloudState.ready = true
  store.state.config.instances = [saved()]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  printerPagesState.reason = null
  printerPagesState.notOpened = null
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: ['192.168.137.177'] }]
})

/** The person pressed "Connect anyway" for it a short while ago, in this tab (KAN-13413). */
const chosenBefore = () => { allowPlain(FERRET); takePress(FERRET) }

const everywhere = expect.objectContaining({ printerId: FERRET, addrs: ['muon-ferret-80ed.local', '192.168.137.177', '192.168.2.3'] })

describe('its page address', () => {
  it('never opened from here before: no socket by itself (I-133), and the page asks for the click instead of saying "Opening" for ever', async () => {
    expect(await openPrinterAt(SLUG)).toBe(false)
    expect(byAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: true })
  })

  it('the click opens it, wherever it is now', async () => {
    await openPrinterAt(SLUG)
    expect(await openPrinterAt(SLUG, true, true)).toBe(true)
    expect(byAddress).toHaveBeenCalledWith(everywhere)
    expect(printerPagesState.notOpened).toBeNull()
  })

  it('chosen a short while ago: opens by itself, wherever it is now, not only at the address it had', async () => {
    chosenBefore()
    expect(await openPrinterAt(SLUG)).toBe(true)
    expect(byAddress).toHaveBeenCalledWith(everywhere)
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('found nowhere: says where it looked, and offers no address of the printer’s to open', async () => {
    byAddress.mockResolvedValue({ ok: false, why: 'unreachable', tried: ['muon-ferret-80ed.local', '192.168.2.3'] })
    // The page offers it first: only that button is consent (KAN-12763).
    await openPrinterAt(SLUG)
    expect(await openPrinterAt(SLUG, true, true)).toBe(false)
    expect(printerPagesState.notOpened).toMatchObject({ ask: false })
    expect(printerPagesState.notOpened).not.toHaveProperty('page')
    expect(printerPagesState.notOpened?.line).toContain('Tried muon-ferret-80ed.local and 192.168.2.3.')
  })

  it('a browser with no way to do it says so, with what else reaches it, and opens nothing', async () => {
    support.lna = false
    await openPrinterAt(SLUG)
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
    expect(byAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false, link: expect.any(String) })
    expect(printerPagesState.notOpened?.line).toContain('Link it to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer.')
    expect(printerPagesState.notOpened?.line).toContain("can't connect without one")
  })
})

describe('a reload, in order: secure name, Muon3D, and only then the plain address', () => {
  const LABEL = 'abcdefghijklmnopqrst.muonlan.net'
  const account = () => { cloudState.printers = [{ id: FERRET, name: 'Ferret · 80ED', online: true, secure_name: LABEL }] as never }
  const openSaved = () => openPrinterAt(SLUG)
  beforeEach(() => {
    chosenBefore()
    // Signed out as far as the address in the bar knows: the saved entry is what it opens.
    discoveryState.cloud = [{ printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: true, localAddrs: ['192.168.137.177'], secureName: LABEL }]
  })

  it('the secure name is tried again, though the plain address was used last', async () => {
    inPlace.mockResolvedValue({ ok: true })
    expect(await openSaved()).toBe(true)
    expect(inPlace).toHaveBeenCalledWith(expect.objectContaining({ name: LABEL }))
    expect(byAddress).not.toHaveBeenCalled()
  })

  it('the name blocked and the account loading late: waits for it, and Muon3D carries it', async () => {
    cloudState.ready = false
    const opening = openSaved()
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(byAddress).not.toHaveBeenCalled()
    account()
    cloudState.ready = true
    expect(await opening).toBe(true)
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(FERRET, expect.any(Function))
    expect(byAddress).not.toHaveBeenCalled()
  })

  it('neither works: the plain address, last', async () => {
    cloudState.ready = false
    const opening = openSaved()
    await new Promise(resolve => setTimeout(resolve, 5))
    account()
    openers.activateCloudPrinter.mockRejectedValue(new Error('no relay'))
    cloudState.ready = true
    expect(await opening).toBe(true)
    expect(openers.activateCloudPrinter.mock.invocationCallOrder[0]).toBeLessThan(byAddress.mock.invocationCallOrder[0])
  })

  it('refused with the person\'s own session: that is the answer, and no plain address after it', async () => {
    cloudState.ready = false
    const opening = openSaved()
    await new Promise(resolve => setTimeout(resolve, 5))
    account()
    openers.activateCloudPrinter.mockRejectedValue({ status: 403 })
    cloudState.ready = true
    expect(await opening).toBe(false)
    expect(byAddress).not.toHaveBeenCalled()
    expect(printerPagesState.refused).toEqual({ slug: SLUG, printerId: FERRET })
  })
})

describe('Try again on the connecting screen', () => {
  it('looks for it at every way in, not at the stale address again', async () => {
    expect(await retryOverSecureName(saved())).toBe(true)
    expect(byAddress).toHaveBeenCalledWith(everywhere)
  })

  it('says why it was not found, on that screen', async () => {
    byAddress.mockResolvedValue({ ok: false, why: 'blocked' })
    expect(await retryOverSecureName(saved())).toBe(false)
    expect(printerPagesState.reason).toContain('Local network access')
  })
})

describe('an unlinked printer does not wait for a service it does not need', () => {
  beforeEach(() => {
    chosenBefore()
    support.session = false
    cloudState.ready = false
    discoveryState.cloud = []
  })

  it('signed out, with the list read: at once', async () => {
    expect(await openPrinterAt(SLUG)).toBe(true)
    expect(byAddress).toHaveBeenCalledOnce()
  })

  it('signed out, with a service that never answers: after a moment, not ten seconds', async () => {
    vi.useFakeTimers()
    discoveryState.cloudChecked = false
    // The page now asks for the list itself. Neither family answers.
    const read = vi.spyOn(cloudApi, 'nearby').mockReturnValue(new Promise(() => {}))
    const other = vi.spyOn(cloudApi, 'nearby6').mockReturnValue(new Promise(() => {}))
    const opening = openPrinterAt(SLUG)
    await vi.advanceTimersByTimeAsync(NEARBY_WAIT_PLAIN_MS - 100)
    expect(byAddress).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(byAddress).toHaveBeenCalledOnce()
    expect(await opening).toBe(true)
    expect(read).toHaveBeenCalledOnce()
    read.mockRestore()
    other.mockRestore()
    vi.useRealTimers()
  })
})

describe('"Connect locally", picked and held', () => {
  const LABEL = 'abcdefghijklmnopqrst.muonlan.net'
  beforeEach(() => {
    cloudState.printers = [{ id: FERRET, name: 'Ferret · 80ED', online: true, secure_name: LABEL }] as never
    chooseRouteMode(FERRET, 'lan')
  })

  it('a reload whose secure name fails, of a printer chosen without encryption a moment ago, stays on this network, never Muon3D', async () => {
    chosenBefore()
    expect(await openPrinterAt(SLUG)).toBe(true)
    expect(inPlace).toHaveBeenCalled()
    expect(byAddress).toHaveBeenCalledWith(expect.objectContaining({ printerId: FERRET }))
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
  })

  it('the click opens it at its plain address when the secure name fails (the person chose the unencrypted way)', async () => {
    // The page offers it first: only that button is consent (KAN-12763).
    await openPrinterAt(SLUG)
    expect(await openPrinterAt(SLUG, true, true)).toBe(true)
    expect(byAddress).toHaveBeenCalledWith(expect.objectContaining({ printerId: FERRET }))
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
  })

  // Review nit 1 (KAN-12442): a choice that only ever used the secure name must not fall to plain http with no click.
  it('a reload of a printer that only ever used its secure name never falls to plain http by itself, and never moves to Muon3D', async () => {
    expect(await openPrinterAt(SLUG)).toBe(false)
    expect(inPlace).toHaveBeenCalled()
    expect(byAddress).not.toHaveBeenCalled()
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: true })
  })

  // Review nit 2: the printer refused the sessionless request at its secure name; a plain one is refused the same.
  it('a refusal at the secure name stops there: no plain http after it, no Muon3D', async () => {
    inPlace.mockRejectedValue({ status: 403 })
    // The page offers it first: only that button is consent (KAN-12763).
    await openPrinterAt(SLUG)
    expect(await openPrinterAt(SLUG, true, true)).toBe(false)
    expect(byAddress).not.toHaveBeenCalled()
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    // Not "Opening" for ever, and not "no access" either: the refusal carried no Muon3D session.
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
    expect(printerPagesState.refused).toBeNull()
  })

  // Delta read: on a reload the account is not read yet, so the printer is the saved record, not the account's.
  it('as the saved record (the account not read yet), a refusal at its secure name says where it stayed, not "Opening" for ever', async () => {
    cloudState.printers = []
    discoveryState.cloud = [{ printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: [], secureName: LABEL }]
    inPlace.mockRejectedValue({ status: 403 })
    expect(await openPrinterAt(SLUG)).toBe(false)
    expect(byAddress).not.toHaveBeenCalled()
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
  })

  it('a secure name that lands late and refuses never moves the held choice to Muon3D', async () => {
    cloudState.printers = []
    discoveryState.cloud = [{ printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: [] }]
    await openPrinterAt(SLUG)
    inPlace.mockRejectedValue({ status: 403 })
    cloudState.printers = [{ id: FERRET, name: 'Ferret · 80ED', online: true }] as never
    discoveryState.cloud = [{ printerId: FERRET, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: [], secureName: LABEL }]
    await vi.waitFor(() => expect(inPlace).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
  })

  // Opus read: the same sessionless refusal at the plain address must not read as "no access" either.
  it('a refusal at the plain address says where it stayed; it is not "no access", and it does not move to Muon3D', async () => {
    printerPagesState.refused = null
    byAddress.mockRejectedValue({ status: 403 })
    // The page offers it first: only that button is consent (KAN-12763).
    await openPrinterAt(SLUG)
    expect(await openPrinterAt(SLUG, true, true)).toBe(false)
    expect(printerPagesState.refused).toBeNull()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
  })

  it('and says why when it is not here, instead of moving', async () => {
    chosenBefore()
    byAddress.mockResolvedValue({ ok: false, why: 'unreachable', tried: ['192.168.2.3'] })
    expect(await openPrinterAt(SLUG)).toBe(false)
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: false })
  })
})

it('a record saved with no .local name is still found at the address its name implies', () => {
  expect(slugForInstance({ ...saved(), mdnsHost: undefined })).toBe(SLUG)
  expect(slugForInstance({ ...saved(), mdnsHost: undefined, name: 'Living Room' })).not.toBe(SLUG)
})
