import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import { beginSignOut, forgetThisDevice } from '@/services/account/sign-out'
import { THEME_CHOICES } from '@/services/account/menu-model'
import { closeSharingCentre, shareIntent } from '@/services/share/share-intent'
import { accountState, loadApprovals } from '@/services/account/state'

const cloud = vi.hoisted(() => ({ state: null as any }))
vi.mock('@/services/muon-cloud/state', async () => {
  const V = (await import('vue')).default
  cloud.state = V.observable({ account: null, printers: [], activePrinterId: null })
  return { cloudState: cloud.state }
})
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => true, consoleServesPage: () => true }))
vi.mock('@/services/muon-cloud/reachable', () => ({ reachState: { reachable: true }, watchCloudReachable: () => () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn(), forgetThisDevice: vi.fn() }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/services/account/state', async () => {
  const V = (await import('vue')).default
  return { accountState: V.observable({ approvals: [] }), loadApprovals: vi.fn(async () => {}) }
})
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
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.find('[data-tid="account-forget-device"]').exists()).toBe(false)
    expect(w.find('[data-tid="menu-help"]').text()).toContain('Help centre')
    expect(w.find('[data-tid="account-keys"]').text()).toContain('Keyboard shortcuts')
    expect(w.html()).not.toMatch(/menu-library|menu-app|menu-remote|account-staff-group/)
    w.destroy()
  })
})

afterEach(() => {
  cloud.state.account = null
  cloud.state.printers = []
  vi.clearAllMocks()
})

/** The shared menu (services/suite/account-menu.ts) draws in a shadow root; what Settings unfolds stays Control's own. */
function shared (w: ReturnType<typeof open>) {
  const root = w.find('.muon-account > span').element.shadowRoot!
  const rows = () => Array.from(root.querySelectorAll<HTMLElement>('[role=menuitem]'))
  return {
    root,
    rows,
    labels: () => rows().map(row => row.querySelector('span')!.textContent),
    row: (label: string) => rows().find(row => row.querySelector('span')!.textContent === label)!,
    openMenu: () => root.querySelector<HTMLElement>('[data-tid=account]')!.click()
  }
}

describe('signed in: the account menu every Muon3D site shares', () => {
  it.each([null, 'admin', 'moderator', 'staff'])('keeps the same minimal actions for role %s', async role => {
    signIn(role)
    const w = open()
    const { root, rows, labels, row, openMenu } = shared(w)
    // The picture is Control's own, and is not loaded before somebody opens the menu.
    expect(w.find('[data-tid="menu-banner"]').exists()).toBe(false)
    openMenu()
    await Vue.nextTick()
    expect(root.querySelector<HTMLSlotElement>('.banner slot')!.assignedElements()[0].querySelector('[data-tid="menu-banner"]')).not.toBeNull()
    expect(root.querySelector('.who')!.textContent).toBe('SPSample Personsample@example.test')
    expect(labels()).toEqual(['Manage account', 'Settings', 'Sign out'])
    expect(rows()[0].getAttribute('href')).toBe('https://accounts.muon3d.com/account')
    expect([rows()[0].getAttribute('target'), rows()[0].getAttribute('rel')]).toEqual(['_blank', 'noopener'])
    const settings = row('Settings')
    expect(settings.getAttribute('aria-expanded')).toBe('false')
    expect(settings.nextElementSibling!.hasAttribute('hidden')).toBe(true)
    settings.click()
    expect(settings.getAttribute('aria-expanded')).toBe('true')
    expect(settings.nextElementSibling!.hasAttribute('hidden')).toBe(false)
    const panel = root.querySelector('slot')!.assignedElements()[0]
    expect(Array.from(panel.querySelectorAll('[role=menuitem]')).map(item => item.getAttribute('data-tid')))
      .toEqual(['menu-help', 'account-keys', 'account-forget-device'])
    expect(panel.querySelector('[data-tid=menu-theme]')).not.toBeNull()
    row('Sign out').click()
    expect(beginSignOut).toHaveBeenCalledTimes(1)
    expect(forgetThisDevice).not.toHaveBeenCalled()
    w.destroy()
  })

  it('only offers the account-wide sharing centre when a printer is owned, with how many people wait', async () => {
    signIn()
    const w = open()
    const { root, labels, row, openMenu } = shared(w)
    openMenu()
    expect(loadApprovals).toHaveBeenCalledTimes(1)
    cloud.state.printers = [{ id: 'other', shared: true, role: 'operator' }]
    await Vue.nextTick()
    expect(labels()).toEqual(['Manage account', 'Settings', 'Sign out'])
    cloud.state.printers.push({ id: 'mine', shared: false, online: false })
    await Vue.nextTick()
    expect(labels()).toEqual(['Manage account', 'Share printers', 'Settings', 'Sign out'])
    expect(row('Share printers').querySelector('.badge')).toBeNull()
    ;(accountState as { approvals: unknown[] }).approvals = [{}, {}]
    await Vue.nextTick()
    expect(row('Share printers').querySelector('.badge')!.textContent).toBe('2')
    expect(row('Share printers').querySelector('.badge')!.getAttribute('aria-label')).toBe('2 waiting')
    row('Share printers').click()
    expect(shareIntent.centre).toBe(true)
    expect(root.querySelector('[role=menu]')).toBeNull()
    closeSharingCentre()
    ;(accountState as { approvals: unknown[] }).approvals = []
    w.destroy()
  })

  it('keeps forget-device under Settings and folds it after closing', async () => {
    signIn()
    const w = open()
    const { root, row, openMenu } = shared(w)
    openMenu()
    row('Settings').click()
    await w.find('[data-tid="account-forget-device"]').trigger('click')
    expect(forgetThisDevice).toHaveBeenCalledTimes(1)
    expect(beginSignOut).not.toHaveBeenCalled()
    expect(root.querySelector('[role=menu]')).toBeNull()
    openMenu()
    expect(row('Settings').getAttribute('aria-expanded')).toBe('false')
    w.destroy()
  })
})

describe('the Theme pill', () => {
  it('has Light, Dark and Auto, and marks the saved mode', async () => {
    expect(THEME_CHOICES.map(c => c.label)).toEqual(['Light', 'Dark', 'Auto'])
    const w = open({ mode: 'auto' })
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.find('[data-tid="menu-theme-auto"]').attributes('aria-checked')).toBe('true')
    expect(w.find('[data-tid="menu-theme-dark"]').attributes('aria-checked')).toBe('false')
    w.destroy()
  })

  it('is one tab stop, and the arrow keys move the choice', async () => {
    const w = open({ mode: 'dark' })
    await w.find('[data-tid="account-settings"]').trigger('click')
    expect(w.findAll('[role="radio"]').wrappers.map(r => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowRight' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'auto' })
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    w.destroy()
  })

  it('does not close the menu on a click inside it (KAN-9887); rows close it themselves', () => {
    const w = open()
    expect(w.find('.v-menu-stub').attributes('data-close-on-content')).toBe('false')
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
