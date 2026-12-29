import { noteStopPressed } from '@/services/print-start/interrupt'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import CommandBar from '../CommandBar.vue'
import { ago } from '@/services/command-bar/rank'

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/flags', () => ({
  controlHomeV3: (config?: { hosted?: boolean }) => config?.hosted === true,
  helpEnabled: () => false,
  searchLabel: () => 'Search printers, files and actions'
}))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => null,
  isForeignSlug: () => false,
  knownPrinters: () => [{ slug: 'a', kind: 'cloud', printerId: 'a' }, { slug: 'b', kind: 'cloud', printerId: 'b' }, { slug: 'c', kind: 'cloud', printerId: 'c' }],
  printerHomePath: () => '/',
  printerPath: (slug: string) => `/${slug}`,
  samePageFor: (_r: unknown, slug: string) => `/${slug}`,
  foreignRecordForSlug: () => null
}))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [{ id: 'a', name: 'Alpha M1' }, { id: 'b', name: 'Beta M1' }, { id: 'c', name: 'Clip M1' }], account: null } }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Local' }))
vi.mock('@/services/muon-ble/link', () => ({ remoteRouteIcon: () => 'cloud', remoteRouteLabel: () => 'Via cloud' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))

const dispatch = vi.fn()
const resolveRoute = vi.fn((to: string) => ({ href: `/app${to}` }))

function show (hosted = true) {
  return shallowMount(CommandBar, {
    computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false, camera: null }) },
    mocks: {
      $store: {
        state: { config: { apiUrl: 'http://x', uiSettings: { general: { enableKeyboardShortcuts: true, confirmOnEstop: false } } } },
        getters: { 'config/getHostConfig': { hosted }, 'config/getDisplayName': 'X', 'config/getTempPresets': [], 'files/getRootFiles': () => undefined, 'macros/getVisibleMacros': [] },
        dispatch,
        commit: vi.fn()
      },
      $route: { params: {}, fullPath: '/', meta: {} },
      $router: { push: vi.fn().mockResolvedValue(undefined), resolve: resolveRoute },
      $vuetify: { breakpoint: { mdAndDown: false } }
    },
    stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' } }
  })
}

async function opened (query = 'm1') {
  const wrapper = show()
  const vm = wrapper.vm as unknown as { show: () => void, query: string, selected: number, open: boolean }
  vm.show()
  vm.query = query
  await wrapper.vm.$nextTick()
  return { wrapper, vm }
}

afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks() })

describe('palette keyboard (Storyboard v3 frame 2.13)', () => {
  it('closes an open search after any local stop and stops listening on teardown', async () => {
    const { wrapper, vm } = await opened()
    expect(vm.open).toBe(true)
    noteStopPressed()
    expect(vm.open).toBe(true)
    await Promise.resolve()
    expect(vm.open).toBe(false)
    wrapper.destroy()
    vm.open = true
    noteStopPressed()
    expect(vm.open).toBe(true)
    await Promise.resolve()
    expect(vm.open).toBe(true)
  })

  it('ArrowDown and ArrowUp move the highlight and wrap at both ends', async () => {
    const { wrapper, vm } = await opened()
    const input = wrapper.find('input')
    const n = wrapper.findAll('[role=option]').length
    expect(n).toBeGreaterThan(2)
    expect(vm.selected).toBe(0)
    await input.trigger('keydown.down')
    expect(vm.selected).toBe(1)
    await input.trigger('keydown.up')
    await input.trigger('keydown.up')
    expect(vm.selected).toBe(n - 1)
    await input.trigger('keydown.down')
    expect(vm.selected).toBe(0)
  })

  it('the highlight returns to the first result when the words change', async () => {
    const { wrapper, vm } = await opened()
    await wrapper.find('input').trigger('keydown.down')
    vm.query = 'clip'
    await wrapper.vm.$nextTick()
    expect(vm.selected).toBe(0)
  })

  it('the mouse and the keys share one highlight', async () => {
    const { wrapper, vm } = await opened()
    await wrapper.findAll('[role=option]').at(2).trigger('mousemove')
    expect(vm.selected).toBe(2)
    await wrapper.find('input').trigger('keydown.down')
    expect(vm.selected).toBe(3 % wrapper.findAll('[role=option]').length)
    expect(wrapper.findAll('[aria-selected=true]')).toHaveLength(1)
  })

  it('names the highlighted result with aria-activedescendant', async () => {
    const { wrapper } = await opened()
    const input = wrapper.find('input')
    const first = wrapper.findAll('[role=option]').at(0)
    // Still a plain text box (existing specs find it by that role); the highlight is announced by aria-activedescendant.
    expect(input.attributes('role')).toBeUndefined()
    expect(input.attributes('aria-controls')).toBe(wrapper.find('[role=listbox]').attributes('id'))
    expect(input.attributes('aria-activedescendant')).toBe(first.attributes('id'))
    await input.trigger('keydown.down')
    expect(input.attributes('aria-activedescendant')).toBe(wrapper.findAll('[role=option]').at(1).attributes('id'))
  })

  it('Enter runs the highlighted result and closes', async () => {
    const { wrapper, vm } = await opened('beta')
    await wrapper.find('input').trigger('keydown.enter')
    await new Promise(resolve => setTimeout(resolve))
    expect((wrapper.vm.$router.push as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('/b')
    expect(vm.open).toBe(false)
  })

  it('Ctrl Enter and Meta Enter open a place in a new tab and leave actions alone', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { wrapper, vm } = await opened('beta')
    await wrapper.find('input').trigger('keydown.enter', { ctrlKey: true })
    expect(open).toHaveBeenCalledWith('/app/b', '_blank', 'noopener')
    expect(wrapper.vm.$router.push).not.toHaveBeenCalled()
    expect(vm.open).toBe(false)
    open.mockClear()
    const again = await opened('beta')
    await again.wrapper.find('input').trigger('keydown.enter', { metaKey: true })
    expect(open).toHaveBeenCalledTimes(1)
    // An action (theme) has nowhere to open: nothing happens and it stays open.
    const act = await opened('theme: dark')
    open.mockClear()
    await act.wrapper.find('input').trigger('keydown.enter', { ctrlKey: true })
    expect(open).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    expect(act.vm.open).toBe(true)
  })

  it('keeps the highlight on a row when the results shrink under it', async () => {
    const { wrapper, vm } = await opened('')
    vm.selected = wrapper.findAll('[role=option]').length - 1
    vm.query = 'qqqq'
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(vm.selected).toBe(0)
    const cloud = (await import('@/services/muon-cloud/state')).cloudState
    vm.query = ''
    await wrapper.vm.$nextTick()
    vm.selected = wrapper.findAll('[role=option]').length - 1
    cloud.printers.splice(0)
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(vm.selected).toBeLessThan(Math.max(1, wrapper.findAll('[role=option]').length))
  })

  it('Enter that confirms an IME choice (composing, or Safari keyCode 229) does nothing', async () => {
    const { wrapper, vm } = await opened('beta')
    await wrapper.find('input').trigger('keydown', { key: 'Enter', keyCode: 229 })
    await wrapper.find('input').trigger('keydown', { key: 'Enter', isComposing: true })
    expect(wrapper.vm.$router.push).not.toHaveBeenCalled()
    expect(vm.open).toBe(true)
  })

  it('the Library row searches what was typed, in a new tab, from Enter or Ctrl Enter', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { wrapper } = await opened('clip')
    const row = wrapper.find('[data-tid=command-library]')
    expect(row.text()).toContain('Search the Library for \u201cclip\u201d')
    await row.trigger('click')
    expect(open).toHaveBeenCalledWith('https://library.muon3d.com/search?q=clip', '_blank', 'noopener')
  })

  it('shows the frame\'s footer and the Try hint, and says Enter opens the highlighted row', async () => {
    const { wrapper } = await opened('')
    const foot = wrapper.find('.command-bar__foot').text()
    expect(foot).toContain('move')
    expect(foot).toContain('open')
    expect(foot).toContain('new tab')
    expect(foot).toContain('Try \u201cpause\u201d, \u201cadd\u201d or \u201ctheme: dark\u201d')
    expect(wrapper.find('.command-bar__row--on .command-bar__verb--on').text()).toMatch(/open$/)
  })

  it('"theme: dark" and "add" are real results', async () => {
    const dark = await opened('theme: dark')
    await dark.wrapper.find('input').trigger('keydown.enter')
    await new Promise(resolve => setTimeout(resolve))
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'dark' })
    const add = await opened('add')
    expect(add.wrapper.find('[data-tid=command-add-printer]').exists()).toBe(true)
  })

  it('says so when nothing matches, and the older palette keeps its own footer', async () => {
    const hosted = await opened('qqqq')
    // The Library row always answers what was typed.
    expect(hosted.wrapper.find('[data-tid=command-library]').exists()).toBe(true)
    const old = show(false)
    ;(old.vm as unknown as { show: () => void }).show()
    ;(old.vm as unknown as { query: string }).query = 'qqqq'
    await old.vm.$nextTick()
    expect(old.find('.command-bar__empty').text()).toContain('Nothing matches')
    expect(old.find('.command-bar__foot').text()).toContain('Enter')
    expect(old.find('.command-bar__try').exists()).toBe(false)
  })
})

describe('ago', () => {
  it('reads minutes, hours and days', () => {
    const now = 10_000_000_000
    expect(ago(now / 1000 - 38 * 60, now)).toBe('38 min')
    expect(ago(now / 1000 - (2 * 60 + 5) * 60, now)).toBe('2 h 05')
    expect(ago(now / 1000 - 3 * 86400, now)).toBe('3 d')
  })
})
