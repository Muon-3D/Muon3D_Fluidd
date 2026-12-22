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
const open = (clicked = false) => openPrinterAt(slugForInstance(saved()), clicked)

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
      line: "Newt ead9's secure address isn't answering on this network.", ask: true, action: 'Connect without encryption', link: ID
    })
  })

  it('the button opens it at its address', async () => {
    await expect(open(true)).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalledWith(expect.objectContaining({ addrs: expect.arrayContaining([IP]), printerId: ID }))
  })

  it('opened that way before: the address, with no click', async () => {
    localStorage.setItem('muonByAddress', JSON.stringify({ [ID]: IP }))
    await expect(open()).resolves.toBe(true)
    expect(openers.secure.connectByAddress).toHaveBeenCalled()
  })

  it('an account printer goes to Muon3D, and no address is asked', async () => {
    cloudState.printers = [{ id: ID, name: 'Newt ead9', online: true, secure_name: NAME }] as never
    await expect(open()).resolves.toBe(true)
    expect(openers.activateCloudPrinter).toHaveBeenCalledWith(ID)
    expect(openers.secure.connectByAddress).not.toHaveBeenCalled()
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
