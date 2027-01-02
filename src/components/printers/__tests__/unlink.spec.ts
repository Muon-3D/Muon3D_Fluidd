import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import store from '@/store'
import { Globals } from '@/globals'
import { forgetUnlinkedPrinter } from '@/services/muon-cloud/activate'
import { currentOpenGeneration } from '@/services/printer-pages/generation'
import i18n from '@/plugins/i18n'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import { cloudApi, CloudError } from '@/services/muon-cloud/api'
import { cloudState, onPrinterUnlinked, reachablePrinters, refreshPrinters, rememberBluetoothOnly, setActiveCloudPrinter } from '@/services/muon-cloud/state'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import { homeCardMenuRows } from '../home-card-menu'
import { printerLinkState } from '@/mixins/printer-entries'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

const account = { id: 'a', name: 'A', email: 'a@example.test', created_at: 1 }
const tile = activePrintTile('printing', 'operator')
const printer = tile.entry.cloud!
const forget = vi.fn()
const confirm = vi.fn(async () => true)
const view = {
  get account () { return cloudState.account },
  $confirm: confirm,
  remove: vi.fn(),
  notice: '',
  noticeLink: null,
  unlinking: false
}
const activate = (id: 'unlink' | 'remove' = 'unlink') =>
  homeCardActions.activate(view as unknown as Parameters<typeof homeCardActions.activate>[0], tile, { id })
const model = (signedIn = true) => homeCardActions.homeCardModel(tile, signedIn, true, false, false)

// Each test starts well past the "just unlinked" window of the one before.
let clock = Date.now()
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(clock += 120_000)
  vi.clearAllMocks()
  printer.shared = false
  cloudState.account = account
  cloudState.printers = [printer]
  view.notice = ''
  onPrinterUnlinked(forget)
  vi.spyOn(cloudApi, 'unlinkPrinter').mockResolvedValue({ ok: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  cloudState.account = null
  cloudState.printers = []
  setActiveCloudPrinter(null)
  onPrinterUnlinked(() => {})
})

describe('Unlink printer from account', () => {
  it('offers a distinct owner action even offline and dispatches it from the menu', async () => {
    const wrapper = mount(HomeCard, {
      i18n,
      propsData: { ...homeCardActions.homeCardModel(tile, true, false, false, false), href: '/hazel' },
      stubs: { 'printer-still': true, 'route-icons': true, 'tone-pill': true, 'shared-with-row': true, 'timer-pill': true }
    })
    try {
      await wrapper.vm.$nextTick()
      await wrapper.get('.hcard__more').trigger('click')
      expect(wrapper.get('[data-tid="card-menu-remove"]').text()).toContain('Remove from Muon3D Print')
      const button = wrapper.get('[data-tid="card-menu-unlink"]')
      expect(button.text()).toContain('Unlink printer from account')
      await button.trigger('click')
      expect(wrapper.emitted('action')).toEqual([[{ id: 'unlink' }]])
    } finally { wrapper.destroy() }
  })

  it.each([true, undefined])('hides and refuses the action when shared is %s', async shared => {
    printer.shared = shared
    expect(homeCardMenuRows(model().menuContext).some(r => r.id === 'unlink')).toBe(false)
    await activate()
    expect(confirm).not.toHaveBeenCalled()
    expect(cloudApi.unlinkPrinter).not.toHaveBeenCalled()
  })

  it('hides unlink on local and signed-out cards', async () => {
    const local = homeCardActions.homeCardModel(activePrintTile('paused', undefined, false), true, true, false, false)
    for (const card of [local, model(false)]) expect(homeCardMenuRows(card.menuContext).some(r => r.id === 'unlink')).toBe(false)
    cloudState.account = null
    await activate()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('keeps Remove from Control browser-only', async () => {
    await activate('remove')
    expect(view.remove).toHaveBeenCalledWith(tile.entry)
    expect(cloudApi.unlinkPrinter).not.toHaveBeenCalled()
  })

  it('explains the effects and leaves both lists alone on cancel', async () => {
    confirm.mockResolvedValueOnce(false)
    await activate()
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Hazel.*shared.*Files and settings.*link it again/),
      expect.objectContaining({ danger: true, buttonTrueText: 'Unlink printer' }))
    expect(cloudApi.unlinkPrinter).not.toHaveBeenCalled()
    expect(forget).not.toHaveBeenCalled()
    expect(cloudState.printers).toEqual([printer])
  })

  it.each(['account', 'share', 'relink'])('rechecks a changed %s after confirmation', async change => {
    confirm.mockImplementationOnce(async () => {
      if (change === 'account') cloudState.account = { ...account, id: 'other' }
      else cloudState.printers = [{ ...printer, shared: change === 'share', linked_at: change === 'relink' ? 2 : 0 }]
      return true
    })
    await activate()
    expect(cloudApi.unlinkPrinter).not.toHaveBeenCalled()
    expect(forget).not.toHaveBeenCalled()
  })

  it('prevents duplicate requests, clears both lists and ignores a late poll', async () => {
    setActiveCloudPrinter(printer.id)
    let finish!: () => void
    vi.spyOn(cloudApi, 'printers').mockReturnValue(new Promise(resolve => { finish = () => resolve({ printers: [printer] }) }))
    const stale = refreshPrinters()
    const first = activate()
    await activate()
    await first
    finish()
    await stale
    expect(cloudApi.unlinkPrinter).toHaveBeenCalledTimes(1)
    expect(cloudApi.unlinkPrinter).toHaveBeenCalledWith('hazel', expect.any(Function))
    expect(forget).toHaveBeenCalledWith('hazel')
    expect(cloudState.activePrinterId).toBeNull()
    expect(cloudState.printers).toEqual([])
    expect(view.notice).toContain('Hazel was unlinked')
    expect(view.unlinking).toBe(false)
  })

  it('removes every saved address for this endpoint, including Bluetooth, without guessing from name or host', async () => {
    onPrinterUnlinked(forgetUnlinkedPrinter)
    const saved = { name: 'Hazel', active: false, apiUrl: 'http://hazel.local', socketUrl: 'ws://hazel.local' }
    const keep = [{ ...saved, endpointId: 'other' }, { ...saved, apiUrl: 'http://old.local' }]
    const key = Globals.LOCAL_INSTANCES_STORAGE_KEY
    const instances = [...keep, { ...saved, endpointId: 'HAZEL' }, { ...saved, endpointId: 'hazel', apiUrl: 'http://new.local' }]
    localStorage.setItem(key, JSON.stringify(instances))
    store.commit('config/setInitInstances', { apiConfig: { temporary: true } })
    rememberBluetoothOnly('hazel', 'Hazel')
    await activate()
    expect(store.state.config.instances).toEqual(keep)
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(keep)
    expect(reachablePrinters().some(p => p.id === 'hazel')).toBe(false)
    localStorage.clear()
  })

  it('does not retry as another account or clear its saved printer after a switch', async () => {
    vi.mocked(cloudApi.unlinkPrinter).mockImplementationOnce(async (_, stillMine) => {
      expect(stillMine?.()).toBe(true)
      cloudState.account = { ...account, id: 'next' }
      expect(stillMine?.()).toBe(false)
      return { ok: true }
    })
    await activate()
    expect(forget).not.toHaveBeenCalled()
    expect(cloudState.printers).toEqual([printer])
  })

  it('leaves no "Unlinking…" notice behind when the account changes during the request', async () => {
    vi.mocked(cloudApi.unlinkPrinter).mockImplementationOnce(async () => {
      cloudState.account = { ...account }
      return { ok: true }
    })
    await activate()
    expect(view.notice).not.toContain('Unlinking')
    expect(view.unlinking).toBe(false)
  })

  it('offers Link at once after a successful unlink, whatever the stale probe, row or service list still says', async () => {
    const lan = { link: { phase: 'linked', account: account.email } } as unknown as DirectoryEntry['lan']
    const probe = { ...tile.entry, cloud: undefined, linkedTo: 'mine' as const, lan, row: { linked: true } } as unknown as DirectoryEntry
    const hosted = { ...tile.entry, cloud: undefined, linkedTo: 'other' as const, lan: undefined, row: { linked: true } } as unknown as DirectoryEntry
    const elsewhere = { ...probe, linkedTo: 'other' as const, lan: { link: { phase: 'linked', account: 'someone@else.test' } } } as unknown as DirectoryEntry
    expect(printerLinkState(probe)).toBe('linked')
    expect(printerLinkState(hosted)).toBe('linked_elsewhere')
    await activate()
    expect(printerLinkState(probe)).toBe('link')
    expect(printerLinkState(hosted)).toBe('link')
    // The printer's own fresh probe already says unlinked while the cached service list still says linked.
    const fresh = { ...probe, linkedTo: 'none' as const, lan: { link: { phase: 'unlinked' } } } as unknown as DirectoryEntry
    expect(printerLinkState(fresh)).toBe('link')
    // A probe that names another account is another account's printer, just unlinked or not.
    expect(printerLinkState(elsewhere)).toBe('linked_elsewhere')
    cloudState.printers = [printer]
    expect(printerLinkState({ ...probe, cloud: printer })).toBe('linked')
  })

  it('stops treating the printer as just unlinked once the account lists it again', async () => {
    const found = { ...tile.entry, cloud: undefined, linkedTo: 'mine' as const } as DirectoryEntry
    await activate()
    vi.spyOn(cloudApi, 'printers').mockResolvedValue({ printers: [printer] })
    await refreshPrinters()
    cloudState.printers = []
    expect(printerLinkState(found)).toBe('linked')
  })

  it('reports a storage failure separately from a successful account unlink', async () => {
    forget.mockImplementationOnce(() => { throw new Error('Storage unavailable') })
    await activate()
    expect(view.notice).toContain('was unlinked, but')
    expect(cloudState.printers).toEqual([])
  })

  it('keeps a newer link when the original DELETE finishes late', async () => {
    vi.mocked(cloudApi.unlinkPrinter).mockImplementationOnce(async () => {
      cloudState.printers = [{ ...printer, linked_at: 10 }]
      return { ok: true }
    })
    await activate()
    expect(view.notice).toContain('changed')
    expect(forget).not.toHaveBeenCalled()
    expect(cloudState.printers[0].linked_at).toBe(10)
  })

  it('explains when the server no longer sees an owner link', async () => {
    vi.mocked(cloudApi.unlinkPrinter).mockRejectedValueOnce(new CloudError('Missing', 404))
    await activate()
    expect(view.notice).toContain('still own')
    expect(forget).not.toHaveBeenCalled()
  })

  it.each(['rejected', 'offline'])('keeps the printer and reports failure when %s', async failure => {
    if (failure === 'offline') vi.mocked(cloudApi.unlinkPrinter).mockRejectedValueOnce(new Error())
    else vi.mocked(cloudApi.unlinkPrinter).mockResolvedValueOnce({ ok: false })
    await activate()
    expect(forget).not.toHaveBeenCalled()
    expect(cloudState.printers).toEqual([printer])
    expect(view.notice).toContain('Could not unlink Hazel')
    expect(view.unlinking).toBe(false)
  })

  it('cancels an open still waiting, as Remove does; a factory-reset note does not', () => {
    const before = currentOpenGeneration()
    forgetUnlinkedPrinter('hazel', 1)
    expect(currentOpenGeneration()).toBe(before)
    forgetUnlinkedPrinter('hazel')
    expect(currentOpenGeneration()).toBeGreaterThan(before)
  })

  it.each([['printing', true], ['paused', true], ['ready', false]] as const)('a %s printer: says STOP goes with it only while printing', async (state, warns) => {
    const was = tile.state
    tile.state = state
    confirm.mockResolvedValueOnce(false)
    try {
      await activate()
    } finally { tile.state = was }
    const [text] = confirm.mock.calls[0] as unknown as [string]
    expect(text.includes("you can't stop this print from here")).toBe(warns)
  })
})
