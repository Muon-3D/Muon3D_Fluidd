/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-11383: a printer saved by address, with no secure name anywhere, whose address changed (DHCP). It cannot prove
 * itself over the secure way, so it is followed by a person's press, and the saved address changes only after the
 * printer's own answer at the new address says the same id.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState, type LanPrinter } from '@/services/muon-cloud/discovery'
import { printerDirectory, savedUpdates } from '@/services/muon-cloud/directory'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

const support = vi.hoisted(() => ({ lna: true }))
vi.mock('@/services/muon-cloud/api', async (orig) => ({ ...(await orig<object>()), hasSession: () => false }))
vi.mock('@/services/muon-cloud/ways-in', async (orig) => ({ ...(await orig<object>()), lnaSupported: () => support.lna }))

const { installPrinterPages, openPrinterAt, printerPagesState } = await import('..')

const ID = 'd4d4d4d4'.repeat(8)
const SLUG = 'larch-1a2b'
const OLD_IP = '192.168.2.3'
const NEW_IP = '192.168.2.77'
const router = { afterEach: vi.fn(), currentRoute: { params: { printer: SLUG } } }
const byAddress = vi.fn()
const openers = {
  activateLocalPrinter: vi.fn(),
  activateCloudPrinter: vi.fn(),
  secure: { connectInPlace: vi.fn(), permissionLine: () => null, openFailureLine: () => null, connectByAddress: byAddress, directFailure: () => null }
}
const saved = () => ({ name: 'Larch · 1A2B', apiUrl: `http://${OLD_IP}`, socketUrl: `ws://${OLD_IP}/websocket`, active: false, endpointId: ID })
const heard = (): LanPrinter => ({ host: NEW_IP, aliases: [NEW_IP], apiUrl: `http://${NEW_IP}`, name: 'Larch · 1A2B', endpointId: ID, link: { phase: 'unlinked' } } as unknown as LanPrinter)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  support.lna = true
  byAddress.mockReset().mockResolvedValue({ ok: true, host: NEW_IP })
  openers.activateLocalPrinter.mockReset().mockResolvedValue(true)
  installPrinterPages(router as unknown as VueRouter, openers)
  store.state.config.instances = [saved()]
  store.state.config.apiUrl = ''
  cloudState.printers = []
  cloudState.ready = true
  discoveryState.cloudChecked = true
  discoveryState.cloudAt = Date.now()
  discoveryState.cloud = []
  discoveryState.found = [heard()]
  printerPagesState.notOpened = null
  printerPagesState.reason = null
})

describe('saved at one address, no secure name, the page\'s own search finds the same id at another', () => {
  it('is one card, the saved one', () => {
    const d = printerDirectory({ account: [], status: {}, email: null, saved: [saved()], found: [heard()], cloudNearby: [], nearby: [], activeCloudId: null, local: null, searching: false })
    expect(d.local).toHaveLength(1)
    expect(d.found).toHaveLength(0)
    expect(d.local[0].endpointId).toBe(ID)
  })

  it('a background claim moves nothing saved', () => {
    expect(savedUpdates([saved()], [heard()])).toEqual([])
    expect(savedUpdates([saved()], [heard()], true)).toEqual([])
  })

  it("the card's press asks the new address too", () => {
    const d = printerDirectory({ account: [], status: {}, email: null, saved: [saved()], found: [heard()], cloudNearby: [], nearby: [], activeCloudId: null, local: null, searching: false })
    const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, (this: unknown, ...a: unknown[]) => unknown> } }).options.methods
    const e = d.local[0] as DirectoryEntry
    const instance = methods.localInstance.call({}, e) as { apiUrl: string }
    // The card opens the address it answers at now, not the dead one.
    expect(instance.apiUrl).toBe(`http://${NEW_IP}`)
  })

  it('its page does not open by itself; the press asks the new address, with the saved one after it', async () => {
    await expect(openPrinterAt(SLUG)).resolves.toBe(false)
    expect(byAddress).not.toHaveBeenCalled()
    expect(printerPagesState.notOpened).toMatchObject({ slug: SLUG, ask: true })
    await expect(openPrinterAt(SLUG, true)).resolves.toBe(true)
    const call = byAddress.mock.calls[0][0]
    expect(call.printerId).toBe(ID)
    expect(call.addrs).toEqual(expect.arrayContaining([NEW_IP, OLD_IP]))
  })

  it('the saved entry is untouched until the printer\'s own answer has been checked at the new address', async () => {
    await openPrinterAt(SLUG)
    // Nothing answered as this printer: the saved address stays.
    byAddress.mockResolvedValue({ ok: false, why: 'mismatch', tried: [NEW_IP, OLD_IP] })
    await openPrinterAt(SLUG, true)
    expect(store.state.config.instances[0]).toMatchObject({ apiUrl: `http://${OLD_IP}`, endpointId: ID })
  })
})

describe('"Replace the saved X?" dismissed (Esc or a click outside resolves false)', () => {
  const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, (this: unknown, ...a: unknown[]) => Promise<unknown>> } }).options.methods
  const old = { name: 'Maple · E5CA', apiUrl: 'http://192.168.2.3', endpointId: 'a1a1a1a1'.repeat(8) }
  const entry = { section: 'found', row: { action: 'open' }, host: 'x.local', name: 'Maple', beside: { access: 'open' }, namesakeOf: { saved: old, only: true } }
  const run = async (answer: boolean) => {
    const dispatch = vi.fn()
    const commit = vi.fn()
    const self = { notice: null, noticeLink: null, routeProblem: null, askMuonLocal: false, $confirm: vi.fn().mockResolvedValue(answer), localInstance: () => ({ name: 'Maple', apiUrl: 'http://x.local' }), $store: { commit, dispatch } }
    await methods.onAction.call(self, entry, 'save')
    return { dispatch, commit }
  }

  it('saves the new printer and replaces nothing', async () => {
    const { dispatch, commit } = await run(false)
    expect(commit).toHaveBeenCalledWith('config/setSaveInstance', expect.anything())
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('only the Replace button removes the old one', async () => {
    const { dispatch } = await run(true)
    expect(dispatch).toHaveBeenCalledWith('config/removeInstance', old)
  })
})
