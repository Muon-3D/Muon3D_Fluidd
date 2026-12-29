import Vue from 'vue'
import Vuetify from 'vuetify'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PrinterPageMenu from '../PrinterPageMenu.vue'
import { nearbyState } from '@/services/muon-ble/nearby'
import { setPanelCodePairing } from '@/services/muon-cloud/activate'
import { chooseRouteMode } from '@/services/muon-cloud/route-choice'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

Vue.use(Vuetify)

const entry = (over: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  key: 'cloud:walnut',
  section: 'cloud',
  name: 'Walnut',
  endpointId: 'walnut',
  health: 'online',
  detail: '',
  host: null,
  active: 'cloud',
  linkedTo: 'mine',
  saved: [],
  cloud: { id: 'walnut', online: true } as DirectoryEntry['cloud'],
  ...over
})

const mountMenu = (e: DirectoryEntry | null, methods: Record<string, unknown> = {}) => {
  const store = {
    state: { config: { apiUrl: 'http://mock.local' }, socket: {}, printer: { printer: {} } },
    getters: { 'server/componentSupport': () => false },
    dispatch: vi.fn()
  }
  return mount(PrinterPageMenu as any, {
    vuetify: new Vuetify(),
    attachTo: document.body,
    mocks: { $store: store, $route: { path: '/walnut', params: {} } },
    computed: { directory: () => ({ cloud: e && e.section === 'cloud' ? [e] : [], local: e && e.section === 'local' ? [e] : [], found: [] }) },
    methods
  } as any)
}

const open = async (w: ReturnType<typeof mountMenu>) => {
  await w.find('[data-tid="printer-page-menu-button"]').trigger('click')
  await Vue.nextTick()
}
const item = (id: string) => document.querySelector(`[data-action="${id}"]`) as HTMLElement | null

afterEach(() => {
  chooseRouteMode('walnut', 'auto')
  setPanelCodePairing(null)
  nearbyState.support = 'unsupported' as typeof nearbyState.support
  document.body.innerHTML = ''
})

describe('the printer page menu (KAN-1429)', () => {
  it('renders a three-dot menu for the printer the page is on', () => {
    nearbyState.support = 'supported'
    const w = mountMenu(entry())
    expect(w.find('[data-tid="printer-page-menu-button"]').exists()).toBe(true)
    w.destroy()
  })

  it('offers Connect over Bluetooth where the card does, and calls the same handler', async () => {
    nearbyState.support = 'supported'
    const connect = vi.fn()
    const w = mountMenu(entry(), { connectOverBluetooth: connect })
    await open(w)
    const bt = item('connect-bluetooth')
    expect(bt?.textContent).toContain('Connect over Bluetooth')
    bt!.click()
    await Vue.nextTick()
    expect(connect).toHaveBeenCalledTimes(1)
    expect((connect.mock.calls[0][0] as DirectoryEntry).cloud?.id).toBe('walnut')
    w.destroy()
  })

  it('offers it for a printer heard nearby even where the browser has no chooser', async () => {
    nearbyState.support = 'unsupported' as typeof nearbyState.support
    const w = mountMenu(entry({ nearby: { device: {} } as DirectoryEntry['nearby'] }))
    await open(w)
    expect(item('connect-bluetooth')).not.toBeNull()
    w.destroy()
  })

  it('greys it, with the reason, where nothing is heard and this browser has no Bluetooth', async () => {
    nearbyState.support = 'unsupported' as typeof nearbyState.support
    const w = mountMenu(entry())
    await open(w)
    expect(item('connect-bluetooth')?.className).toContain('v-list-item--disabled')
    expect(item('connect-bluetooth')?.textContent).toContain("This browser can't use Bluetooth")
    w.destroy()
  })

  it('held on the local network offers Bluetooth, lists Connected locally as the current route, and no Muon3D route off the account (KAN-2487, KAN-3586, I-881)', async () => {
    nearbyState.support = 'supported'
    chooseRouteMode('walnut', 'lan')
    const w = mountMenu(entry({ section: 'local', active: 'local', cloud: undefined }))
    await open(w)
    expect(item('connect-local')?.className).toContain('v-list-item--disabled')
    expect(item('connect-local')?.textContent).toContain('Connected locally')
    expect(item('connect-cloud')).toBeNull()
    expect(item('connect-bluetooth')?.className).not.toContain('v-list-item--disabled')
    w.destroy()
  })

  it('held on Muon3D offers Connect locally and Bluetooth, never Muon3D', async () => {
    nearbyState.support = 'supported'
    chooseRouteMode('walnut', 'cloud')
    const w = mountMenu(entry())
    await open(w)
    expect(item('connect-cloud')).toBeNull()
    expect(item('connect-local')).not.toBeNull()
    expect(item('connect-bluetooth')).not.toBeNull()
    w.destroy()
  })

  it('in Auto offers every route, including the one it is on, so it can be held (KAN-3414)', async () => {
    nearbyState.support = 'supported'
    const w = mountMenu(entry())
    await open(w)
    expect(item('connect-cloud')).not.toBeNull()
    expect(item('connect-local')).not.toBeNull()
    expect(item('connect-bluetooth')).not.toBeNull()
    w.destroy()
  })

  it('has no menu when the page is on no linked printer, and never offers a pairing entry while the switch is off', async () => {
    nearbyState.support = 'supported'
    setPanelCodePairing(false)
    const none = mountMenu(null)
    expect(none.find('[data-tid="printer-page-menu-button"]').exists()).toBe(false)
    none.destroy()
    const w = mountMenu(entry())
    await open(w)
    expect(document.body.textContent).not.toMatch(/pair/i)
    w.destroy()
  })
})

describe('one Bluetooth item on the printer page (KAN-3588)', () => {
  it('has Connect over Bluetooth and no Pair this browser', async () => {
    nearbyState.support = 'supported'
    for (const on of [true, false]) {
      setPanelCodePairing(on)
      const w = mountMenu(entry())
      await open(w)
      expect(item('connect-bluetooth')).not.toBeNull()
      expect(item('pair-browser')).toBeNull()
      expect(document.body.textContent).not.toContain('Pair this browser')
      w.destroy()
      document.body.innerHTML = ''
    }
  })
})

it('keeps the printer note, its polite live region and Close together in the bottom stack', async () => {
  const more = document.createElement('div')
  more.className = 'message-stack__more'
  document.body.appendChild(more)
  const w = mountMenu(entry())
  await w.setData({ notice: 'Ready' })
  const note = more.querySelector('[data-tid="printer-page-menu-note"]')
  expect(note?.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain('Ready')
  note!.querySelector('button')!.click()
  await Vue.nextTick()
  expect(note!.classList.contains('v-snack--active')).toBe(false)
  w.destroy()
  expect(more.children).toHaveLength(0)
})
