import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import { defineComponent } from 'vue'
import type { VNode } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { beginSignOut } from '@/services/account/sign-out'
import * as accountsMod from '@/services/muon-cloud/accounts'
import { ACCOUNTS_ACCOUNT_URL } from '@/services/account/links'

vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: {
    account: null as null | Record<string, unknown>,
    printers: [] as Array<Record<string, unknown>>,
    printersLoaded: true
  }
}))
vi.mock('@/services/muon-cloud/centralLogin', () => ({
  centralLoginEnabled: vi.fn(() => true),
  consoleServesPage: vi.fn(() => true)
}))
vi.mock('@/services/muon-cloud/accounts', async () => {
  const actual = await vi.importActual<typeof import('@/services/muon-cloud/accounts')>('@/services/muon-cloud/accounts')
  return {
    ...actual,
    accountsSignInEnabled: vi.fn(() => false),
    beginAccountsSignIn: vi.fn()
  }
})
vi.mock('@/services/account/state', () => ({ accountState: { approvals: [] }, loadApprovals: async () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn() }))
vi.mock('@/components/layout/AppUserMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../CloudAccountDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../LinkPrinterDialog.vue', () => ({ default: { template: '<div />' } }))

function mountMenu (options: {
  account?: null | Record<string, unknown>
  appearance?: 'light' | 'dark' | 'auto'
  locale?: string
  dispatch?: ReturnType<typeof vi.fn>
} = {}) {
  cloudState.account = (options.account ?? null) as typeof cloudState.account
  const dispatch = options.dispatch ?? vi.fn()
  return {
    dispatch,
    wrapper: mount(CloudAccountMenu, {
      mocks: {
        $vuetify: { theme: { dark: true, currentTheme: { primary: '#80d6d1' } } },
        $store: {
          state: {
            config: {
              apiUrl: '',
              uiSettings: {
                general: { locale: options.locale ?? 'en' },
                theme: { appearance: options.appearance ?? 'dark', isDark: true }
              }
            },
            socket: { open: false }
          },
          getters: {
            'config/getDisplayName': 'Muon3D',
            'config/getInstances': [],
            'auth/getCurrentUser': null
          },
          dispatch
        }
      },
      stubs: {
        'v-menu': defineComponent({ render (this: Vue, h): VNode { return h('div', [this.$scopedSlots.activator?.({ on: {}, attrs: {} }), this.$slots.default]) } }),
        AppBtn: defineComponent({ render (this: Vue, h): VNode { return h('button', { attrs: { type: 'button', ...this.$attrs }, on: this.$listeners }, this.$slots.default) } }),
        'router-link': defineComponent({
          props: { to: { type: [String, Object], default: '' } },
          render (this: Vue & { to: unknown }, h): VNode { return h('a', { attrs: { 'data-to': typeof this.to === 'string' ? this.to : JSON.stringify(this.to) } }, this.$slots.default) }
        }),
        'frame-icon': defineComponent({ render (h): VNode { return h('span', { class: 'stub-icon' }) } }),
        AppQrCode: defineComponent({ render (h): VNode { return h('div', { attrs: { 'data-tid': 'stub-qr' } }) } })
      }
    })
  }
}

afterEach(() => {
  cloudState.account = null
  cloudState.printers = []
  vi.clearAllMocks()
})

describe('Control top-right profile menu (§1.5)', () => {
  it('renders signed-out Sign in button and overflow menu with locked cloud actions', () => {
    const { wrapper } = mountMenu({ account: null })
    expect(wrapper.find('[data-tid="topbar-sign-in"]').text()).toContain('Sign in')
    expect(wrapper.find('[data-tid="account-more"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="account-menu-signed-out"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="account-create"]').exists()).toBe(true)
    // Locked items when signed out (padlock glyph; clicking opens sign-in)
    expect(wrapper.find('[data-tid="menu-share-lock"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="menu-remote-lock"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="account-sign-out"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('renders signed-in header with full email and account link in §1.5 order', () => {
    vi.mocked(accountsMod.accountsSignInEnabled).mockReturnValue(true)
    const { wrapper } = mountMenu({
      account: {
        id: 'u1',
        name: 'Jack Wilson',
        email: 'jack@muon3d.com',
        created_at: 1,
        staff_role: 'admin'
      }
    })

    expect(wrapper.find('[data-tid="account-face"]').text().trim()).toBe('J')
    expect(wrapper.find('[data-tid="account-menu-name"]').text()).toBe('Jack Wilson')
    expect(wrapper.find('[data-tid="account-menu-email"]').text()).toBe('jack@muon3d.com')

    const manage = wrapper.find('[data-tid="account-open"]')
    expect(manage.exists()).toBe(true)
    expect(manage.text()).toContain('Manage your MUON3D account')
    expect(manage.attributes('href')).toBe(ACCOUNTS_ACCOUNT_URL)

    // Verify group ordering per §1.5
    const html = wrapper.html()
    const order = [
      'Manage your MUON3D account',
      'Theme',
      'Units',
      'Language',
      'Printers',
      'Add a printer',
      'Share printers',
      'Remote access',
      'Apps',
      'Library',
      'Slicer',
      'Muon app',
      'Help',
      'Help centre',
      'Send a report',
      "What's new",
      'Keyboard shortcuts',
      'Muon3D staff',
      'Sign out'
    ]
    let lastIndex = -1
    for (const label of order) {
      const idx = html.indexOf(label)
      expect(idx, `expected "${label}" in menu`).toBeGreaterThan(lastIndex)
      lastIndex = idx
    }
    wrapper.destroy()
  })

  it('links to local /account when cutover flag is off', () => {
    vi.mocked(accountsMod.accountsSignInEnabled).mockReturnValue(false)
    const { wrapper } = mountMenu({
      account: { id: 'u1', name: 'Jack Wilson', email: 'jack@muon3d.com', created_at: 1 }
    })
    const manage = wrapper.find('[data-tid="account-open"]')
    expect(manage.exists()).toBe(true)
    expect(manage.attributes('data-to')).toBe('/account')
    wrapper.destroy()
  })

  it('switches theme via the 3-way pill', async () => {
    const { wrapper, dispatch } = mountMenu({
      account: { id: 'u1', name: 'Jack Wilson', email: 'jack@muon3d.com', created_at: 1 },
      appearance: 'dark'
    })
    await wrapper.find('[data-tid="menu-theme-light"]').trigger('click')
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    await wrapper.find('[data-tid="menu-theme-auto"]').trigger('click')
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'auto' })
    wrapper.destroy()
  })

  it('shows Muon app QR on click and hides it on second click', async () => {
    const { wrapper } = mountMenu({
      account: { id: 'u1', name: 'Jack Wilson', email: 'jack@muon3d.com', created_at: 1 }
    })
    expect(wrapper.find('[data-tid="menu-muon-app-qr"]').exists()).toBe(false)
    await wrapper.find('[data-tid="menu-muon-app"]').trigger('click')
    expect(wrapper.find('[data-tid="menu-muon-app-qr"]').exists()).toBe(true)
    await wrapper.find('[data-tid="menu-muon-app"]').trigger('click')
    expect(wrapper.find('[data-tid="menu-muon-app-qr"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('calls beginSignOut when Sign out is clicked', async () => {
    const { wrapper } = mountMenu({
      account: { id: 'u1', name: 'Jack Wilson', email: 'jack@muon3d.com', created_at: 1 }
    })
    await wrapper.find('[data-tid="account-sign-out"]').trigger('click')
    expect(beginSignOut).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it('hides staff group for non-staff and shows Admin only for moderator', () => {
    const normal = mountMenu({
      account: { id: 'u1', name: 'User', email: 'u@example.test', created_at: 1 }
    })
    expect(normal.wrapper.find('[data-tid="account-staff-group"]').exists()).toBe(false)
    normal.wrapper.destroy()

    const mod = mountMenu({
      account: { id: 'u2', name: 'Mod', email: 'm@example.test', created_at: 1, staff_role: 'moderator' }
    })
    expect(mod.wrapper.find('[data-tid="account-staff-group"]').exists()).toBe(true)
    expect(mod.wrapper.find('[data-tid="account-admin"]').exists()).toBe(true)
    expect(mod.wrapper.find('[data-tid="account-fleet"]').exists()).toBe(false)
    mod.wrapper.destroy()
  })
})
