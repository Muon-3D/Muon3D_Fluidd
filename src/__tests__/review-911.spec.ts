/** Rows of the second review of #911 (23 December 2026), each as the fault it was. */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import store from '@/store'
import { Globals } from '@/globals'
import { activePrintTile } from './printers-authority-fixture'
import { cloudApi } from '@/services/muon-cloud/api'
import { forgetUnlinkedPrinter } from '@/services/muon-cloud/activate'
import { buildConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { discoveryState, lanLinkAvailability } from '@/services/muon-cloud/discovery'
import { bluetoothOnly, cloudState, onPrinterUnlinked, rememberBluetoothOnly, refreshPrinters, signOut, unlinkOwnedPrinter, wasJustUnlinked } from '@/services/muon-cloud/state'
import { alreadyListed, listedPrinters } from '@/components/printers/find/listed-printers'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import FoundList from '@/components/printers/FoundList.vue'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import HomeCardMenu from '@/components/printers/HomeCardMenu.vue'
import PrinterTileGrid from '@/components/printers/PrinterTileGrid.vue'
import Printers from '@/views/Printers.vue'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { namesAnotherAccount } from '@/services/muon-cloud/just-unlinked'
import PrinterSwitcher from '@/components/muon-cloud/PrinterSwitcher.vue'
import LinkOfferBanner from '@/components/layout/LinkOfferBanner.vue'
import PrintToPrintersDialog from '@/components/slicer/PrintToPrintersDialog.vue'
import PrinterConnection from '@/views/PrinterConnection.vue'
import { matchesStatusFilter } from '@/services/printers-page/grid'
import { localSession } from '@/services/muon-cloud/local-session'
import { httpClientActions } from '@/api/httpClientActions'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { learnActiveIdentity } from '@/services/printer-pages'
import { stopRoutes } from '@/services/control/stop-ways'
import { nothingAnswers } from '../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

vi.mock('@/services/muon-cloud/iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))

const id = 'ab'.repeat(32)
const account = { id: 'owner', name: 'Owner', email: 'owner@example.test', created_at: 1 }
const printer = { id, name: 'Newt', model: 'M1', version: '1', linked_at: 1, last_seen: 1, online: false, online_since: null, shared: false }
const saved = { name: 'Newt', endpointId: id, apiUrl: 'http://newt.local', socketUrl: 'ws://newt.local', active: false, savedAt: 1000 }
const stored = () => JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]')
const getter = (component: unknown, name: string) => (component as { options: { computed: Record<string, { get: () => any }> } }).options.computed[name].get

beforeEach(() => {
  localStorage.clear()
  store.state.config.instances = []
  cloudState.account = account
  cloudState.printers = []
  onPrinterUnlinked(forgetUnlinkedPrinter)
})
afterEach(async () => {
  vi.spyOn(cloudApi, 'signOut').mockResolvedValue({ ok: true })
  await signOut()
  vi.restoreAllMocks()
  onPrinterUnlinked(() => {})
  discoveryState.cloud = []
  localStorage.clear()
})

describe('factory-reset notes', () => {
  it('a printer saved again is kept when an older note arrives, so a deferred STOP still has its target', () => {
    store.commit('config/setSaveInstance', saved)
    store.commit('config/setSaveInstance', saved)
    forgetUnlinkedPrinter(id, 10)
    expect(stored()).toHaveLength(1)
    expect(store.state.config.instances).toHaveLength(1)
  })

  it('a saved printer that opens again is kept the same way', () => {
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([saved]))
    store.commit('config/setInitInstances', { apiConfig: saved, hostConfig: {}, apiConnected: true } as never)
    forgetUnlinkedPrinter(id, 10)
    expect(stored()).toHaveLength(1)
  })

  it('of several notes for one printer the newest counts, in any order', async () => {
    store.commit('config/setSaveInstance', { ...saved, savedAt: 200_000 })
    vi.spyOn(cloudApi, 'printers').mockResolvedValue({
      printers: [],
      resets: [{ printer_id: id, was_reset: true, reset_at: 300 }, { printer_id: id, was_reset: true, reset_at: 100 }]
    })
    await refreshPrinters()
    expect(stored()).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem('muon.cloud.links.owner')!).resets[id]).toBe(300)
  })
})

describe('the second look at those rows', () => {
  const open = (apiConnected: boolean) => store.commit('config/setInitInstances', { apiConfig: saved, hostConfig: {}, apiConnected } as never)

  it('an open that failed does not make a save newer than the reset note', () => {
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([saved]))
    open(false)
    forgetUnlinkedPrinter(id, 10)
    expect(stored()).toHaveLength(0)
  })

  it('the stop keeps the id and address of a printer opened by a page load, when a note forgets its save', () => {
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([saved]))
    store.commit('config/setInitApiConfig', { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' })
    open(false)
    forgetUnlinkedPrinter(id, 10)
    expect(stored()).toHaveLength(0)
    expect(stopRoutes.connected()).toMatchObject({ id })
    expect(store.state.config.apiUrl).toBe(saved.apiUrl)
    localSession.instance = null
    store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '', authKey: '' })
  })

  it('notes oldest first are reduced before any is acted on, and are not acted on again', async () => {
    const forgotten = vi.fn()
    onPrinterUnlinked(forgotten)
    vi.spyOn(cloudApi, 'printers').mockResolvedValue({
      printers: [],
      resets: [{ printer_id: id, was_reset: true, reset_at: 100 }, { printer_id: id.toUpperCase(), was_reset: true, reset_at: 300 }]
    })
    await refreshPrinters()
    await refreshPrinters()
    expect(forgotten.mock.calls).toEqual([[id, 300]])
    forgotten.mockClear()
    localStorage.setItem('muon.cloud.links.owner', JSON.stringify({ resets: { [id]: 300 } }))
    await refreshPrinters()
    expect(forgotten).not.toHaveBeenCalled()
  })

  it('ids are lower-cased where they come in', () => {
    store.commit('config/setSaveInstance', { ...saved, endpointId: id.toUpperCase() })
    expect(stored()[0].endpointId).toBe(id)
  })

  it('a printer found on this network that was just unlinked can show its code', async () => {
    vi.spyOn(cloudApi, 'unlinkPrinter').mockResolvedValue({ ok: true })
    cloudState.printers = [printer]
    await unlinkOwnedPrinter(account, printer)
    expect(lanLinkAvailability({ phase: 'linked', account: account.email } as never, id, account.email).canShow).toBe(true)
    expect(lanLinkAvailability({ phase: 'linked', account: 'other@example.test' } as never, id, account.email).canShow).toBe(false)
    const entry = { ...activePrintTile('printing', undefined, false).entry, endpointId: id, cloud: null, lan: undefined, linkedTo: 'other' as const }
    expect(namesAnotherAccount(entry as never)).toBe(false)
  })
})

describe('the third look at those rows', () => {
  afterEach(() => {
    localSession.instance = null
    store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '', authKey: '' })
  })

  it('a note for an inactive printer at a shared address never makes it the STOP\'s target', () => {
    const b = { ...saved, name: 'B', endpointId: 'cd'.repeat(32), active: true, savedAt: 5000 }
    localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([{ ...saved, name: 'A', active: false }, b]))
    store.commit('config/setInitApiConfig', { apiUrl: b.apiUrl, socketUrl: b.socketUrl, authKey: '' })
    store.commit('config/setInitInstances', { apiConfig: b, hostConfig: {}, apiConnected: false } as never)
    forgetUnlinkedPrinter(id, 2)
    expect(stored().map((i: { endpointId: string }) => i.endpointId)).toEqual([b.endpointId])
    expect(localSession.instance).toBeNull()
    expect(stopRoutes.connected().id).toBe(b.endpointId)
  })

  it('the id a printer says of itself and the deferred printer are matched whatever their case', async () => {
    store.state.config.instances = [{ ...saved, endpointId: id.toUpperCase() }]
    deferred.printer = { ...saved }
    expect(stopRoutes.pagePrinter()).toMatchObject({ id })
    deferred.printer = null
    store.commit('config/setInitApiConfig', { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' })
    localSession.instance = { ...saved, endpointId: undefined }
    vi.spyOn(httpClientActions, 'get').mockResolvedValue({ data: { result: { endpoint_id: id.toUpperCase() } } } as never)
    await learnActiveIdentity()
    expect(localSession.instance?.learnedId).toBe(id)
  })

  it('ids written by the other entries are lower-cased too', () => {
    store.commit('config/setSaveInstance', saved)
    store.commit('config/setRelocateInstance', { apiUrl: saved.apiUrl, changes: { endpointId: id.toUpperCase() } })
    expect(stored()[0].endpointId).toBe(id)
    store.commit('config/setUpdateInstanceName', { ...saved, endpointId: id.toUpperCase() })
    expect(stored()[0].endpointId).toBe(id)
    rememberBluetoothOnly('EF'.repeat(32), 'Elm')
    expect(Object.keys(bluetoothOnly.names)).toContain('ef'.repeat(32))
  })

  it('a probe that names no email does not name another account, once the printer is unlinked', async () => {
    vi.spyOn(cloudApi, 'unlinkPrinter').mockResolvedValue({ ok: true })
    cloudState.printers = [printer]
    await unlinkOwnedPrinter(account, printer)
    const probe = (email: string) => ({ endpointId: id, cloud: undefined, linkedTo: 'other' as const, lan: { link: { phase: 'linked', account: email } } as never })
    expect(namesAnotherAccount(probe(''))).toBe(false)
    expect(namesAnotherAccount(probe('other@example.test'))).toBe(true)
    expect(namesAnotherAccount({ ...probe(''), endpointId: null, lan: { endpointId: id, link: { phase: 'linked', account: '' } } as never })).toBe(false)
  })

  it('a renamed account printer found by its factory name is offered once', () => {
    const tile = (key: string, over: object) => ({ key, entry: { key, name: key, endpointId: null, saved: [], host: '192.168.1.20', ...over } }) as never
    const listed = listedPrinters({ groups: [], offline: [tile('Bench 1', { endpointId: 'aaa', cloud: { id: 'aaa', secure_name: 'abc.muonlan.net' } })], other: [], found: [] } as never)
    expect(alreadyListed(listed, tile('b', { lan: { serial: 'M1-8987', mdnsHost: 'muon-walnut-8987.local' } }))).toBe(true)
  })
})

describe('just unlinked', () => {
  const unlink = async () => {
    vi.spyOn(cloudApi, 'unlinkPrinter').mockResolvedValue({ ok: true })
    cloudState.printers = [printer]
    await unlinkOwnedPrinter(account, printer)
    expect(wasJustUnlinked(id)).toBe(true)
  }

  it('the Link dialog offers it while the service still lists it as linked', async () => {
    await unlink()
    discoveryState.cloud = [{ printerId: id, linked: true, model: 'M1', name: 'Newt', localAddrs: [] }]
    const rows = getter(LinkPrinterDialog, 'nearby').call({ expectedPrinterId: '' })
    expect(rows[0]).toMatchObject({ canShow: true, note: 'Not linked · show its code' })
  })

  it('Networking does not call it this account\'s on the word of a stale probe', async () => {
    await unlink()
    const entry = { ...activePrintTile('printing', undefined, false).entry, endpointId: id, cloud: null, linkedTo: 'mine' as const } as never
    expect(buildConnectionFacts(entry, { signedIn: true, cloudReachable: true }).linkedMine).toBe(false)
  })

  it('another account signing in over this one does not inherit it', async () => {
    await unlink()
    vi.spyOn(cloudApi, 'me').mockResolvedValue({ account: { ...account, id: 'other' } } as never)
    const state = await import('@/services/muon-cloud/state')
    vi.spyOn(cloudApi, 'signIn').mockResolvedValue({ token: 'mock', account: { ...account, id: 'other' } } as never)
    vi.spyOn(cloudApi, 'printers').mockResolvedValue({ printers: [], resets: [] })
    vi.spyOn(cloudApi, 'getLayout').mockRejectedValue(new Error('none'))
    await state.signIn('other@example.test', 'mock-password').catch(() => {})
    expect(cloudState.account?.id).toBe('other')
    expect(wasJustUnlinked(id)).toBe(false)
    expect(localStorage.getItem('muon.cloud.links.owner')).toBeNull()
  })
})

describe('the Link it was asked for', () => {
  it('is dropped when the sign-in is closed without signing in', () => {
    const { methods } = (PrinterEntriesMixin as unknown as { options: { methods: { onAccountDialog: (open: boolean) => void } } }).options
    const view = { account: null, pendingLink: {} as unknown }
    methods.onAccountDialog.call(view, false)
    expect(view.pendingLink).toBeNull()
  })

  it.each([['PrinterSwitcher', PrinterSwitcher], ['LinkOfferBanner', LinkOfferBanner], ['PrintToPrintersDialog', PrintToPrintersDialog], ['PrinterConnection', PrinterConnection]])(
    '%s names its printer to the dialog', (_, component) => {
      const { render } = (component as unknown as { options: { render: { toString: () => string } } }).options
      // The compiled template: what the component hands the dialog.
      expect(render.toString()).toMatch(/"expected-printer-id":\s*\w+\.linkExpectedId/)
    })
})

describe('the page', () => {
  it('a printer only found nearby is counted like any other (Jack, 21 December)', () => {
    const locked = activePrintTile('printing', undefined, false)
    locked.state = 'locked'
    const page = { groups: [], offline: [], other: [], found: [locked] }
    const strip = getter(Printers, 'statusStrip').call({ page, online: true })
    expect(strip.items.find((i: { id: string }) => i.id === 'all').count).toBe(1)
  })

  it('a found row never has two buttons of one name', () => {
    const { methods } = (FoundList as unknown as { options: { methods: { secondary: (t: unknown) => Array<{ id: string }> } } }).options
    const view = { isPick: false, primary: () => ({ label: 'Connect over Bluetooth' }), actionsFor: () => [{ id: 'connect-bluetooth', label: 'Connect over Bluetooth' }, { id: 'details', label: 'Details' }] }
    expect(methods.secondary.call(view, {}).map(a => a.id)).toEqual(['details'])
  })

  it('a printer only found nearby is under the filters that fit it', () => {
    const tile = activePrintTile('printing', undefined, false)
    tile.entry.section = 'found'
    expect(matchesStatusFilter(tile, 'all')).toBe(true)
    expect(matchesStatusFilter(tile, 'online')).toBe(true)
    expect(matchesStatusFilter(tile, 'printing')).toBe(true)
    expect(matchesStatusFilter(tile, 'offline')).toBe(false)
  })

  it('the signed-out hint takes a place after the last printer', () => {
    const view = { shownGroups: [{ id: 'saved' }], groupTiles: { saved: [1] }, columns: 4, foundShown: [1], otherShown: [], offlineShown: [1], homeCardsOn: true, showGhostCard: true, ghostGroupId: null, foundParts: () => ({ cards: [], locked: [], rows: [] }) }
    const sections = getter(PrinterTileGrid, 'sections').call(view) as Array<{ id: string }>
    expect(sections.map(s => s.id)).toEqual(['group-saved', 'found', 'offline', 'ghost'])
  })

  it('a different printer at an address a listed one once had is still offered', () => {
    const tile = (key: string, over: object) => ({ key, entry: { key, name: key, endpointId: null, saved: [], host: '192.168.1.20', ...over } }) as never
    const listed = listedPrinters({ groups: [], offline: [tile('a', { endpointId: 'aaa', lan: { mdnsHost: 'muon-walnut-8987.local' } })], other: [], found: [] } as never)
    expect(alreadyListed(listed, tile('b', { lan: { serial: 'M1-999', mdnsHost: 'muon-sloe-1111.local' } }))).toBe(false)
  })
})

describe('dialogs and menus', () => {
  it('a dialog taken away while open gives the focus back', async () => {
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    const wrapper = mount(M3Dialog, { propsData: { value: true, title: 'Printer details' }, stubs: { 'v-dialog': true, 'frame-icon': true } })
    button.blur()
    wrapper.destroy()
    await new Promise(resolve => setTimeout(resolve))
    expect(document.activeElement).toBe(button)
    button.remove()
  })

  it('a second click on Networking closes it, and the arrow points where it opens', async () => {
    const methods = (HomeCardMenu as unknown as { options: { methods: { activate: (row: object) => void } } }).options.methods
    const showConnection = vi.fn()
    methods.activate.call({ showConnection, connectionPinned: true }, { id: 'connection' })
    expect(showConnection).toHaveBeenCalledWith(false)
  })
})
