import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/plugins/i18n'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { discoveryState } from '@/services/muon-cloud/discovery'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '@/services/printers-page/model'
import Printers from '@/views/Printers.vue'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import LockedPrinterCard from '@/components/share/LockedPrinterCard.vue'
import { homeCardMenuRows, type HomeCardMenuAction } from '../home-card-menu'

const local = (fields: Partial<DirectoryEntry> = {}, state: TileState = 'offline'): PrinterTile => {
  const tile = activePrintTile('printing', undefined, false)
  tile.state = state
  Object.assign(tile.entry, { active: null, linkedTo: 'unknown', health: 'offline' }, fields)
  return tile
}
const menu = (tile: PrinterTile, signedIn = true) =>
  homeCardMenuRows(homeCardActions.homeCardModel(tile, signedIn, true, false, false).menuContext)
const item = (tile: PrinterTile) => menu(tile).find((a): a is HomeCardMenuAction => a.id === 'link')
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Pick<PrinterEntriesMixin, 'link' | 'onSignedIn'> } }).options.methods
const listActions = (entry: DirectoryEntry) => {
  const view = { account: {}, actionsFor: () => [{ id: 'link' }], $t: i18n.t.bind(i18n) }
  const { tileActions } = (Printers as unknown as { options: { methods: { tileActions: (entry: DirectoryEntry) => CardAction[] } } }).options.methods
  return tileActions.call(view, entry)
}

afterEach(() => { discoveryState.cloud = [] })

describe('KAN-12457 expanded printer actions', () => {
  it.each(['ready', 'printing', 'paused', 'offline', 'error', 'connecting', 'reconnecting', 'unreachable', 'here', 'new', 'nearby', 'locked'] as const)(
    'offers the existing link flow on an unlinked %s tile', async state => {
      const tile = local({ section: ['new', 'nearby', 'here'].includes(state) ? 'found' : 'local' }, state)
      expect(item(tile)).toMatchObject({ label: 'link', disabled: false })
      const onFoundAction = vi.fn()
      await homeCardActions.activate({ onFoundAction } as unknown as Parameters<typeof homeCardActions.activate>[0], tile, { id: 'link' })
      expect(onFoundAction).toHaveBeenCalledWith(tile.entry, 'link')
      expect(listActions(tile.entry)).toEqual([
        expect.objectContaining({ label: 'Link printer', disabled: false }),
        expect.objectContaining({ id: 'details', label: 'Details' })
      ])
    }
  )

  it('opens the nearby menu signed out and emits the existing link event', async () => {
    const tile = local({ section: 'found', linkedTo: 'none' }, 'here')
    const wrapper = mount(HomeCard, {
      i18n,
      propsData: { ...homeCardActions.homeCardModel(tile, false, true, false, false), href: '/hazel' },
      stubs: { 'printer-still': true, 'route-icons': true, 'tone-pill': true, 'shared-with-row': true }
    })
    try {
      await wrapper.vm.$nextTick()
      await wrapper.get('.hcard__more').trigger('click')
      const button = wrapper.get('[data-tid="card-menu-link"]')
      expect(button.text()).toContain('Link printer')
      await button.trigger('click')
      expect(wrapper.emitted('action')).toEqual([[{ id: 'link' }]])
    } finally { wrapper.destroy() }
  })

  it('labels an existing link and only offers unlink on the confirmed owner row', () => {
    const owner = activePrintTile('paused', 'operator')
    owner.entry.cloud!.shared = false
    expect(item(owner)).toMatchObject({ label: 'linked', disabled: true })
    expect(menu(owner).some(a => a.id === 'unlink')).toBe(true)
    expect(listActions(owner.entry).map(a => a.label)).toEqual(['Linked', 'Unlink printer from account', 'Details'])
    const lan = local({ linkedTo: 'mine' })
    expect(item(lan)).toMatchObject({ label: 'linked', disabled: true })
    expect(menu(lan).some(a => a.id === 'unlink')).toBe(false)
  })

  it.each([
    activePrintTile('paused', 'operator'), activePrintTile('printing', 'viewer'),
    local({ linkedTo: 'other' }), local({ section: 'found', linkedTo: 'other' }),
    local({ beside: { printerId: 'hazel', name: 'Hazel', model: 'M1', access: 'locked', linked: true, localAddrs: [] } })
  ])('never offers to take over another account’s printer ($key)', async tile => {
    expect(item(tile)).toMatchObject({ label: 'linked_elsewhere', disabled: true })
    expect(menu(tile).some(a => a.id === 'unlink')).toBe(false)
    expect(listActions(tile.entry)).toEqual([
      expect.objectContaining({ label: 'Linked to another account', disabled: true }),
      expect.objectContaining({ id: 'details' })
    ])
    const onFoundAction = vi.fn()
    await homeCardActions.activate({ onFoundAction } as unknown as Parameters<typeof homeCardActions.activate>[0], tile, { id: 'link' })
    expect(onFoundAction).not.toHaveBeenCalled()
  })

  it('resumes after sign-in with the LAN host and binds the code to this printer', () => {
    const view = { account: null, link: methods.link } as unknown as PrinterEntriesMixin
    methods.link.call(view, local({ host: 'hazel.local' }).entry)
    expect(view.accountDialog).toBe(true)
    Object.assign(view, { account: { id: 'a' } })
    methods.onSignedIn.call(view)
    expect(view).toMatchObject({ linkDialog: true, linkExpectedId: 'hazel', linkHost: 'hazel.local', linkPrinterId: '' })
  })

  it('rechecks discovery before starting a link', () => {
    const view = { account: {} } as PrinterEntriesMixin
    const tile = local()
    discoveryState.cloud = [{ printerId: 'hazel', name: 'Hazel', model: 'M1', linked: true, localAddrs: [] }]
    methods.link.call(view, tile.entry)
    expect(view.linkDialog).toBeFalsy()
    discoveryState.cloud[0].linked = false
    methods.link.call(view, tile.entry)
    expect(view).toMatchObject({ linkDialog: true, linkPrinterId: 'hazel', linkHost: '' })
  })

  it('opens manual code entry when no route is available', () => {
    const view = { account: {} } as PrinterEntriesMixin
    methods.link.call(view, local().entry)
    expect(view).toMatchObject({ linkDialog: true, linkPrinterId: '', linkHost: '', linkExpectedId: 'hazel' })
  })
})

describe('locked nearby card', () => {
  it('offers Details, and says whose link it is, and sends the press on', async () => {
    const tile = local({ section: 'found', linkedTo: 'other' }, 'locked')
    const wrapper = mount(LockedPrinterCard, {
      i18n,
      propsData: { name: 'Hazel', printerKey: tile.key, printerId: 'hazel', actions: listActions(tile.entry) },
      stubs: { 'printer-still': true, 'frame-icon': true, 'printer-access-request': true }
    })
    try {
      expect(wrapper.get('[data-tid="locked-link"]').text()).toBe('Linked to another account')
      expect((wrapper.get('[data-tid="locked-link"]').element as HTMLButtonElement).disabled).toBe(true)
      await wrapper.get('[data-tid="locked-details"]').trigger('click')
      expect(wrapper.emitted('action')).toEqual([['details']])
    } finally { wrapper.destroy() }
  })
})
