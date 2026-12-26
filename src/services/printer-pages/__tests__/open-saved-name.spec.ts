/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12763: a printer saved by its secure name takes the same ways in as every other open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { hiddenName } from '@/init'
import { chooseRouteMode } from '@/services/muon-cloud/route-choice'
import { allowPlain, forgetPlainMemory, takePress } from '@/services/muon-cloud/plain-choice'

const { installPrinterPages, openPrinterAt, printerPagesState, slugForInstance } = await import('..')

const ID = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const IP = '192.168.1.20'

const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: {
    connectInPlace: vi.fn(),
    permissionLine: () => null,
    openFailureLine: () => null,
    connectByAddress: vi.fn(),
    directFailure: () => null
  }
}
const router = { afterEach: vi.fn(), currentRoute: { params: {} as Record<string, string> } }

const saved = (): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true, endpointId: ID })
const open = (clicked = false, anyway = false) => openPrinterAt(slugForInstance(saved()), clicked, anyway)
/** The person pressed "Connect anyway" for it a short while ago, in this tab (KAN-13413). */
const chosenBefore = () => { allowPlain(ID); takePress(ID) }

beforeEach(() => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (X11) Chrome/150.0.0.0 Safari/537.36' })
  openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
  openers.activateCloudPrinter.mockReset().mockResolvedValue(undefined)
  openers.secure.connectInPlace.mockReset().mockResolvedValue({ ok: false, why: 'unreachable' })
  openers.secure.connectByAddress.mockReset().mockResolvedValue({ ok: true })
  installPrinterPages(router as unknown as VueRouter, openers)
  store.state.config.instances = [saved()]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  cloudState.ready = true
  printerPagesState.notOpened = null
  discoveryState.cloudChecked = true
  discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: [IP], secureName: NAME }]
})

afterEach(() => {
  discoveryState.cloud = []
  store.state.config.instances = []
  localStorage.clear()
  forgetPlainMemory()
  sessionStorage.clear()
})

describe('a printer saved by its secure name (KAN-12763)', () => {
  it('opens over the name when it answers, and asks no address', async () => {
    openers.secure.connectInPlace.mockResolvedValue({ ok: true })
    await expect(open()).resolves.toBe(true)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(openers.activateLocalPrinter).not.toHaveBeenCalled()
  })

  it('never opened without encryption: one line and the person’s choice, and nothing plain', async () => {
    await expect(open()).resolves.toBe(false)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({
      line: expect.stringContaining('There is no secure connection to Newt ead9 right now, because '), ask: true, action: 'Connect anyway', link: ID
    })
  })

  it('the button opens it at its address', async () => {
    await open()
    await expect(open(true, true)).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalledWith(expect.objectContaining({ addrs: expect.arrayContaining([IP]), printerId: ID }))
  })

  it('chosen a short while ago: the address, with no click', async () => {
    chosenBefore()
    await expect(open()).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
  })
})

describe('consent is only the button that says so (KAN-12763)', () => {
  it('"Try again", pressed with no offer on the screen, opens nothing plain', async () => {
    await expect(open(true)).resolves.toBe(false)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    // And the offer is made again, not remembered as taken.
    expect(printerPagesState.notOpened?.action).toBe('Connect anyway')
  })

  it('a name that hangs: nothing plain until the button, then the address', async () => {
    openers.secure.connectInPlace.mockImplementation(async (o: { probe?: unknown }) =>
      o.probe ? { ok: false, why: 'late' } : { ok: false, why: 'slow', probe: Promise.resolve('late') })
    await expect(open()).resolves.toBe(false)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened?.ask).toBe(true)
    await expect(open(true, true)).resolves.toBe(true)
  })

  it('the browser keeping the page off the network: its own reason, and no button', async () => {
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'denied' }) } })
    openers.secure.connectInPlace.mockResolvedValue({ ok: false, why: 'blocked' })
    openers.secure.openFailureLine = (() => 'Your browser blocked access.') as never
    await expect(open()).resolves.toBe(false)
    expect(printerPagesState.notOpened).toMatchObject({ line: 'Your browser blocked access.', ask: false })
    expect(printerPagesState.notOpened?.action).toBeUndefined()
    openers.secure.openFailureLine = (() => null) as never
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: undefined })
  })

  it('signed out, the same offer, with linking', async () => {
    await expect(open()).resolves.toBe(false)
    expect(printerPagesState.notOpened).toMatchObject({ ask: true, link: ID })
  })

  it('a name already known is asked at once, not after the service’s list', async () => {
    discoveryState.cloudChecked = false
    openers.secure.connectInPlace.mockResolvedValue({ ok: true })
    const started = Date.now()
    await expect(open()).resolves.toBe(true)
    expect(Date.now() - started).toBeLessThan(500)
    discoveryState.cloudChecked = true
  })

  it('going to the same printer’s page while it is opening from "/" changes nothing', async () => {
    chosenBefore()
    router.currentRoute.params = {}
    openers.secure.connectInPlace.mockImplementation(async () => {
      router.currentRoute.params = { printer: slugForInstance(saved()) }
      return { ok: false, why: 'unreachable' }
    })
    await expect(open()).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
    router.currentRoute.params = {}
  })
})

describe('an account printer whose Muon3D route fails while the name is hidden (KAN-12763)', () => {
  beforeEach(() => {
    cloudState.printers = [{ id: ID, name: 'Newt ead9', online: true, secure_name: NAME }] as never
    openers.activateCloudPrinter.mockRejectedValue(new Error('No path to the printer: the relay is unreachable'))
  })
  const before = chosenBefore

  it('opened by its address before: it falls through to it', async () => {
    before()
    await expect(open()).resolves.toBe(true)
    expect(openers.activateCloudPrinter).toHaveBeenCalled()
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
  })

  it('never before: the offer and nothing plain; the button then opens the address', async () => {
    await expect(open()).resolves.toBe(false)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ action: 'Connect anyway', link: null })
    await expect(open(true, true)).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
  })

  it.each([403, 401])('a refusal (%d) stays a refusal', async status => {
    before()
    openers.activateCloudPrinter.mockRejectedValue({ status })
    await open().catch(() => {})
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
  })

  it('a person who chose Muon3D is not moved by the failure', async () => {
    before()
    chooseRouteMode(ID, 'cloud')
    await open().catch(() => {})
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    chooseRouteMode(ID, 'auto')
  })

  it('a person who chose "Connect locally" is not moved onto Muon3D', async () => {
    before()
    chooseRouteMode(ID, 'lan')
    await open()
    expect(openers.activateCloudPrinter).not.toHaveBeenCalled()
    chooseRouteMode(ID, 'auto')
  })
})

describe('whether the page load starts on a saved secure name (KAN-12763)', () => {
  const answers = (yes: boolean) => vi.fn(async () => yes)

  it('does when the name answers, and not when it does not', async () => {
    await expect(hiddenName(saved(), null, answers(true))).resolves.toBe(false)
    await expect(hiddenName(saved(), null, answers(false))).resolves.toBe(true)
  })

  it.each([
    ['a plain address', { apiUrl: `http://${IP}` }],
    ['a name outside the printers’ zone', { apiUrl: 'https://printer.example.com' }],
    ['an entry with no id', { endpointId: undefined }]
  ])('leaves %s as it was', async (_what, change) => {
    const ask = answers(false)
    await expect(hiddenName({ ...saved(), ...change }, null, ask)).resolves.toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it('never on a printer’s own page', async () => {
    await expect(hiddenName(saved(), 'http://muon3d.local', answers(false))).resolves.toBe(false)
  })
})

describe('the second round of review (KAN-12763)', () => {
  const plainEntry = (): InstanceConfig => ({ ...saved(), apiUrl: `http://${IP}`, socketUrl: `ws://${IP}/websocket` })

  it('an entry saved at http that also has a secure name, never used plain here: the offer, and the button opens it', async () => {
    store.state.config.instances = [plainEntry()]
    const slug = slugForInstance(plainEntry())
    await openPrinterAt(slug)
    expect(printerPagesState.notOpened?.action).toBe('Connect anyway')
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
    await expect(openPrinterAt(slug, true, true)).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
  })

  it('an offer left on the screen for another printer is no consent for this one', async () => {
    printerPagesState.notOpened = { slug: 'other-1234', line: 'x', page: null, ask: true, action: 'Connect anyway' }
    await open(true, true)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
  })

  it('a press on anything without the offer’s own action is no consent', async () => {
    printerPagesState.notOpened = { slug: slugForInstance(saved()), line: 'x', page: null, ask: true }
    await open(true, true)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
  })

  it('a printer saved by its address alone gets the same offer', async () => {
    store.state.config.instances = [{ ...plainEntry(), endpointId: undefined }]
    discoveryState.cloud = []
    await openPrinterAt(slugForInstance({ ...plainEntry(), endpointId: undefined }))
    expect(printerPagesState.notOpened).toMatchObject({ ask: true, action: 'Connect anyway' })
  })
})
