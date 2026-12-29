import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import AccountMenuTheme from '../AccountMenuTheme.vue'
import AccountAppearance from '@/components/account/AccountAppearance.vue'
import { beginSignOut, forgetThisDevice } from '@/services/account/sign-out'
import { closeSharingCentre, shareIntent } from '@/services/share/share-intent'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const cloud = vi.hoisted(() => ({ state: null as any }))
const session = vi.hoisted(() => ({ stamp: null as string | null }))
vi.mock('@/services/muon-cloud/api', async real => ({ ...await real<object>(), sessionStamp: () => session.stamp }))
vi.mock('@/services/muon-cloud/state', async () => {
  const V = (await import('vue')).default
  cloud.state = V.observable({ ready: true, account: null, printers: [], activePrinterId: null })
  return { cloudState: cloud.state }
})
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => true, consoleServesPage: () => true }))
vi.mock('@/services/muon-cloud/reachable', () => ({ reachState: { reachable: true }, watchCloudReachable: () => () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn(), forgetThisDevice: vi.fn() }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../CloudAccountDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../LinkPrinterDialog.vue', () => ({ default: { template: '<div />' } }))

const dispatch = vi.fn()

function open (opts: { mode?: string } = {}) {
  return mount(CloudAccountMenu, {
    mocks: {
      $t: (key: string) => key,
      $store: {
        state: { config: { apiUrl: 'http://x', uiSettings: { theme: { isDark: true, mode: opts.mode ?? 'dark' }, general: { locale: 'en' } } }, socket: { open: false } },
        getters: { 'config/getDisplayName': 'M1', 'config/getInstances': [], 'auth/getCurrentUser': null },
        dispatch
      }
    },
    stubs: {
      AppUserMenu: true,
      'v-menu': { props: { closeOnContentClick: { type: Boolean, default: true } }, template: '<div class="v-menu-stub" :data-close-on-content="String(closeOnContentClick)"><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      'router-link': { template: '<a><slot /></a>' },
      'frame-icon': true,
      AppBtn: { template: '<button @click="$emit(\'click\')"><slot /></button>' },
      'photo-face': true
    }
  })
}

const signIn = (staff_role?: unknown) => { cloud.state.account = { id: 'a', name: 'Sample Person', email: 'sample@example.test', created_at: 1, staff_role } }

describe('signed out menu (frame 2.8)', () => {
  it('offers a more button and the sign-in card with both ways in', () => {
    const w = open()
    expect(w.find('[data-tid="topbar-more"]').exists()).toBe(true)
    expect(w.get('[data-tid=account-library]').attributes('href')).toBe('https://library.muon3d.com/')
    const card = w.find('[data-tid="signin-card"]')
    expect(card.text()).toContain('Sign in to reach your printers from anywhere and share them')
    expect(card.find('[data-tid="menu-sign-in"]').text()).toBe('Sign in')
    expect(card.find('[data-tid="menu-create-account"]').text()).toBe('Create account')
    expect(w.find('[data-tid="account"]').exists()).toBe(false)
    w.destroy()
  })

  it('hides sharing even with stale printers, and offers only guest settings', async () => {
    cloud.state.printers = [{ id: 'p1', shared: false }]
    const w = open()
    expect(w.find('[data-tid="menu-share"]').exists()).toBe(false)
    expect(w.find('[data-tid="account-sign-out"]').exists()).toBe(false)
    expect(w.find('[data-tid="menu-theme"]').exists()).toBe(false)
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.find('[data-tid="menu-theme"]').exists()).toBe(true)
    expect(w.find('[data-tid="account-forget-device"]').exists()).toBe(false)
    expect(w.find('[data-tid="menu-help"]').text()).toContain('Help centre')
    expect(w.find('[data-tid="account-keys"]').text()).toContain('Keyboard shortcuts')
    expect(w.find('[data-tid="account-keys"]').text()).toContain('?')
    expect(w.html()).not.toMatch(/menu-library|menu-app|menu-remote|account-staff-group/)
    w.destroy()
  })
})

afterEach(() => {
  cloud.state.account = null
  cloud.state.printers = []
  vi.clearAllMocks()
})

describe('signed in menu (frame 2.9)', () => {
  it.each([null, 'admin', 'moderator', 'staff'])('keeps the same minimal actions for role %s', async role => {
    signIn(role)
    const w = open()
    const rows = () => Array.from(w.element.querySelectorAll<HTMLElement>('[role="menuitem"]'), row => row.dataset.tid)
    expect(rows()).toEqual(['account-open', 'account-library', 'account-profile', 'account-models', 'account-printers', 'menu-help', 'account-keys', 'account-settings', 'account-sign-out'])
    expect(w.find('[data-tid="account-profile"]').text()).toBe('My account')
    expect(w.find('[data-tid="account-models"]').attributes('href')).toBe('https://library.muon3d.com/library/all')
    expect(w.find('[data-tid="account-printers"]').text()).toBe('My printers')
    const card = w.find('[data-tid="account-card"]')
    expect(card.text()).toContain('Sample Person')
    expect(card.text()).toContain('sample@example.test')
    const manage = card.find('[data-tid="account-open"]')
    expect(manage.text()).toBe('Manage your MUON3D account')
    expect(manage.element.tagName).toBe('A')
    expect(manage.attributes()).toMatchObject({ href: 'https://accounts.muon3d.com/account', target: '_blank', rel: 'noopener' })
    const settings = w.find('[data-tid="account-settings"]')
    expect(settings.attributes('aria-expanded')).toBe('false')
    await settings.trigger('click')
    expect(settings.attributes('aria-expanded')).toBe('true')
    expect(rows()).toEqual(['account-open', 'account-library', 'account-profile', 'account-models', 'account-printers', 'menu-help', 'account-keys', 'account-settings', 'menu-look', 'account-forget-device', 'account-sign-out'])
    expect(w.find('[data-tid="menu-theme"]').exists()).toBe(true)
    await settings.trigger('click')
    await w.find('[data-tid="account-sign-out"]').trigger('click')
    expect(beginSignOut).toHaveBeenCalledTimes(1)
    expect(forgetThisDevice).not.toHaveBeenCalled()
    w.destroy()
  })

  it('only offers the account-wide sharing centre when a printer is owned', async () => {
    signIn()
    const w = open()
    const share = () => w.find('[data-tid="menu-share"]')
    expect(share().exists()).toBe(false)
    cloud.state.printers = [{ id: 'other', shared: true, role: 'operator' }]
    await Vue.nextTick()
    expect(share().exists()).toBe(false)
    cloud.state.printers.push({ id: 'mine', shared: false, online: false })
    await Vue.nextTick()
    expect(share().text()).toBe('Share printers')
    await share().trigger('click')
    expect(shareIntent.centre).toBe(true)
    closeSharingCentre()
    expect(Array.from(w.element.querySelectorAll<HTMLElement>('[role="menuitem"]'), row => row.dataset.tid))
      .toEqual(['account-open', 'account-library', 'account-profile', 'account-models', 'account-printers', 'menu-share', 'menu-help', 'account-keys', 'account-settings', 'account-sign-out'])
    cloud.state.printers = [{ id: 'legacy' }]
    await Vue.nextTick()
    expect(share().exists()).toBe(true)
    cloud.state.printers = []
    await Vue.nextTick()
    expect(share().exists()).toBe(false)
    w.destroy()
  })

  it('keeps forget-device under Settings and collapses it after closing', async () => {
    signIn()
    const w = open()
    await w.setData({ menu: true })
    await w.find('[data-tid="account-settings"]').trigger('click')
    await w.find('[data-tid="account-forget-device"]').trigger('click')
    expect(forgetThisDevice).toHaveBeenCalledTimes(1)
    expect(beginSignOut).not.toHaveBeenCalled()
    expect(w.find('[data-tid="account-settings"]').attributes('aria-expanded')).toBe('false')
    w.destroy()
  })
})

describe('the Theme pill', () => {
  it('uses the same picker for Appearance, including an automatic setting and live updates from the menu', async () => {
    const theme = Vue.observable({ mode: 'dark', isDark: true, color: '#80d6d1' })
    const dispatch = vi.fn()
    const appearance = mount(AccountAppearance, {
      mocks: { $store: { state: { config: { uiSettings: { theme } } }, dispatch } }
    })
    const picker = appearance.find('[data-tid="setting-theme-mode"]')
    expect(picker.findComponent(AccountMenuTheme).exists()).toBe(true)
    expect(picker.findAll('[role="radiogroup"][aria-label="Theme"] [role="radio"]').wrappers.map(b => b.text()))
      .toEqual(['Light', 'Dark', 'Auto'])
    expect(picker.find('[data-tid="menu-theme"]').exists()).toBe(false)
    expect(picker.find('[aria-checked=true]').text()).toBe('Dark')
    await picker.find('[aria-checked=true]').trigger('keydown', { key: 'ArrowDown' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'auto' })
    theme.mode = 'light'
    await Vue.nextTick()
    expect(picker.findAll('[aria-checked=true]').length).toBe(1)
    expect(picker.find('[aria-checked=true]').text()).toBe('Light')
    expect(picker.find('[tabindex="0"]').text()).toBe('Light')
    await appearance.find('[data-tid="accent-blue"]').trigger('click')
    expect(dispatch).toHaveBeenLastCalledWith('config/setAppearance', { color: '#7aa7ff' })
    appearance.destroy()
  })

  it('uses menu choices inside the printer-local menu as well', async () => {
    const w = mount(AccountMenuTheme, {
      mocks: { $store: { state: { config: { uiSettings: { theme: { isDark: false, mode: 'light' } } } }, dispatch } }
    })
    expect(w.find('[role="group"][aria-label="Theme"]').exists()).toBe(true)
    expect(w.findAll('[role="menuitemradio"]').length).toBe(3)
    await w.find('[aria-checked="true"]').trigger('keydown', { key: 'ArrowRight' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'dark' })
    w.destroy()
  })

  it('keeps the Theme group inside the Account menu with a single active choice', () => {
    signIn()
    const w = open({ mode: 'light' })
    expect(w.findAll('[role="menu"] [role="group"][aria-label="Theme"] [role="menuitemradio"]').length).toBe(3)
    expect(w.findAll('[role="menuitemradio"][aria-checked="true"]').length).toBe(1)
    expect(w.find('[role="menu"] [role="radiogroup"]').exists()).toBe(false)
    w.destroy()
  })

  it('has Light, Dark and Auto, and marks the saved mode', async () => {
    const w = open({ mode: 'auto' })
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.findAll('[role="menuitemradio"]').wrappers.map(c => c.text())).toEqual(['Light', 'Dark', 'Auto'])
    expect(w.find('[data-tid="menu-theme-auto"]').attributes('aria-label')).toBe('As the computer')
    expect(w.find('[data-tid="menu-theme-auto"]').attributes('aria-checked')).toBe('true')
    expect(w.find('[data-tid="menu-theme-dark"]').attributes('aria-checked')).toBe('false')
    w.destroy()
  })

  it('is one tab stop, and the arrow keys move the choice', async () => {
    const w = open({ mode: 'dark' })
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.findAll('[role="menuitemradio"]').wrappers.map(r => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowRight' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'auto' })
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    w.destroy()
  })

  it('does not close the menu on a click inside it (KAN-9887); rows close it themselves', () => {
    const w = open()
    expect(w.find('.v-menu-stub').attributes('data-close-on-content')).toBe('false')
    signIn()
    const signed = open()
    expect(signed.find('.v-menu-stub').attributes('data-close-on-content')).toBe('false')
    signed.destroy()
    w.destroy()
  })

  it('saves the choice through the same appearance action as Account > Appearance', async () => {
    const w = open()
    await w.find('[data-tid="account-settings"]').trigger('click')
    await w.find('[data-tid="menu-theme-light"]').trigger('click')
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    w.destroy()
  })
})

describe('your library in the bar (KAN-14887)', () => {
  const link = (w: ReturnType<typeof open>) => w.find('[data-tid="header-my-library"]')

  it('is a link directly left of the account circle when signed in', () => {
    signIn()
    const w = open()
    expect(link(w).element.tagName).toBe('A')
    expect(link(w).attributes()).toMatchObject({
      href: 'https://library.muon3d.com/', target: '_blank', rel: 'noopener noreferrer', title: 'Your library', 'aria-label': 'Your library, opens in a new tab'
    })
    const order = w.element.innerHTML
    expect(order.indexOf('data-tid="header-my-library"')).toBeLessThan(order.indexOf('data-tid="account"'))
    expect(w.find('[data-tid="account-library"]').exists()).toBe(true)
    w.destroy()
  })

  it('is not there signed out, and leaves no placeholder', () => {
    cloud.state.ready = true
    const w = open()
    expect(link(w).exists()).toBe(false)
    expect(w.find('.muon-account__hold').exists()).toBe(false)
    w.destroy()
  })

  it('holds its place while a stored session is still being checked', async () => {
    cloud.state.ready = false
    session.stamp = 'stored'
    const w = open()
    expect(w.findAll('.muon-account__hold')).toHaveLength(2)
    expect(w.find('[data-tid="topbar-sign-in"]').exists()).toBe(false)
    signIn()
    cloud.state.ready = true
    await Vue.nextTick()
    expect(w.find('.muon-account__hold').exists()).toBe(false)
    expect(link(w).exists()).toBe(true)
    session.stamp = null
    w.destroy()
  })
})
